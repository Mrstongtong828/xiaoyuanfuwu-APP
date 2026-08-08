// cloudfunctions/pickupClean/index.js
// 定时清理菜鸟驿站缓存记录 + 监控
// ---------------------------------------------------------------
// 触发方式：
//   1) config.json 定时触发器（默认每天 03:30，可自行修改 cron）
//   2) 手动调用：action: 'clean'（云开发控制台测试 / 其他函数调用）
//
// 清理规则（与 pickup/cainiao.js 的 cleanExpiredCache 保持一致）：
//   1) pickup 集合中 source='cainiao' 且缓存已过期（cainiaoCacheExpireAt < now）的待取件记录
//   2) pickup 集合中 source='cainiao' 且缺失 cainiaoCacheExpireAt 的待取件记录（兜底）
//   3) pickup 集合中 source='cainiao' 且超过保留天数的历史记录（默认 7 天）
//
// 监控：
//   - 每次执行结果写入 pickupCleanLogs 集合（后台“菜鸟对接”页可查看）
//   - 可选订阅消息通知：配置 CAINIAO_CLEAN_TEMPLATE_ID + CAINIAO_CLEAN_NOTIFY_OPENIDS 后
//     每次执行向指定 openid 发送通知；需在小程序内提前完成一次性订阅授权，且模板字段
//     （thing1/number2/time3）需与你在微信公众平台申请的模板一致。
//
// 环境变量：
//   CAINIAO_RETENTION_DAYS     历史记录保留天数，默认 7
//   CAINIAO_MAX_REMOVE         单次任务最大删除条数，默认 2000
//   CAINIAO_CLEAN_TEMPLATE_ID  订阅消息模板 ID（可选）
//   CAINIAO_CLEAN_NOTIFY_OPENIDS  接收通知的小程序用户 openid，逗号分隔（可选）

const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const COLLECTION = 'pickup'
const LOG_COLLECTION = 'pickupCleanLogs'
const DEFAULT_RETENTION_DAYS = 7
const DEFAULT_MAX_REMOVE = 2000

function pad2(value) {
  return String(value).padStart(2, '0')
}

function formatTopTimestamp(date = new Date()) {
  const shifted = new Date(date.getTime() + 8 * 3600 * 1000)
  return (
    `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())} ` +
    `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`
  )
}

function getRetentionDays() {
  const raw = Number(process.env.CAINIAO_RETENTION_DAYS)
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_RETENTION_DAYS
}

function getMaxRemove() {
  const raw = Number(process.env.CAINIAO_MAX_REMOVE)
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_REMOVE
}

async function removeBatch(where) {
  const res = await db.collection(COLLECTION).where(where).remove()
  return res.stats.removed || 0
}

async function cleanExpiredCache(maxRemove) {
  const now = Date.now()
  let removedTotal = 0

  // 1) 过期缓存
  let left = maxRemove
  while (left > 0) {
    const count = await removeBatch({
      source: 'cainiao',
      status: 'pending',
      cainiaoCacheExpireAt: _.lt(now),
    })
    if (count === 0) break
    removedTotal += count
    left -= count
  }

  // 2) 缺失过期时间的待取件记录（兜底）
  left = maxRemove
  while (left > 0) {
    const count = await removeBatch({
      source: 'cainiao',
      status: 'pending',
      cainiaoCacheExpireAt: _.exists(false),
    })
    if (count === 0) break
    removedTotal += count
    left -= count
  }

  // 3) 超过保留天数的历史记录
  const retentionDays = getRetentionDays()
  const cutoff = new Date(now - retentionDays * 24 * 3600 * 1000)
  left = maxRemove
  while (left > 0) {
    const count = await removeBatch({
      source: 'cainiao',
      createTime: _.lt(cutoff),
    })
    if (count === 0) break
    removedTotal += count
    left -= count
  }

  return { removedTotal, retentionDays }
}

async function writeLog(entry) {
  try {
    await db.collection(LOG_COLLECTION).add({ data: entry })
  } catch (err) {
    console.error('[pickupClean] 写入清理日志失败:', err)
  }
}

// 订阅消息通知（可选，未配置时跳过；失败不影响清理结果）
async function sendNotify(stats) {
  const templateId = String(process.env.CAINIAO_CLEAN_TEMPLATE_ID || '').trim()
  const openids = String(process.env.CAINIAO_CLEAN_NOTIFY_OPENIDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  if (!templateId || openids.length === 0) {
    return { skipped: true, message: '未配置订阅消息通知（CAINIAO_CLEAN_TEMPLATE_ID / CAINIAO_CLEAN_NOTIFY_OPENIDS）' }
  }

  const results = []
  for (const openid of openids) {
    try {
      await cloud.openapi.subscribeMessage.send({
        touser: openid,
        templateId,
        page: 'pages/pickup/list/list',
        data: {
          thing1: { value: String(stats.title || '取件码缓存清理') },
          number2: { value: String(stats.removedTotal ?? 0) },
          time3: { value: String(stats.time || formatTopTimestamp()) }
        }
      })
      results.push({ openid, ok: true })
    } catch (err) {
      console.error('[pickupClean] 订阅消息发送失败:', openid, err)
      results.push({ openid, ok: false, message: err.errMsg || err.message || '发送失败' })
    }
  }
  return { skipped: false, results }
}

exports.main = async (event = {}) => {
  const trigger = event.Type === 'Timer' || event.TriggerName === 'pickupCleanTimer' ? 'timer' : (event.action === 'clean' ? 'manual' : '')
  if (!trigger) {
    return { success: false, message: '该云函数仅用于定时清理，或手动传入 action=clean' }
  }

  const startedAt = Date.now()
  const retentionDays = getRetentionDays()
  try {
    const result = await cleanExpiredCache(getMaxRemove())
    const stats = {
      trigger,
      removedTotal: result.removedTotal,
      retentionDays: result.retentionDays,
    }
    const summary = {
      success: true,
      data: result,
      message: `已清理 ${result.removedTotal} 条过期菜鸟缓存记录`,
    }
    console.log('[pickupClean]', JSON.stringify(summary))
    await writeLog({
      ...stats,
      success: true,
      durationMs: Date.now() - startedAt,
      message: summary.message,
      createTime: db.serverDate(),
    })
    const notify = await sendNotify({ ...stats, title: '取件码缓存清理完成', time: formatTopTimestamp() })
    return { ...summary, notify }
  } catch (err) {
    console.error('[pickupClean] 清理失败:', err)
    const message = err.message || '清理失败'
    await writeLog({
      trigger,
      success: false,
      durationMs: Date.now() - startedAt,
      message,
      removedTotal: 0,
      retentionDays,
      createTime: db.serverDate(),
    })
    return { success: false, message }
  }
}
