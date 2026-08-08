// cloudfunctions/credential_keeper/index.js
// 凭证健康检查定时云函数
// ---------------------------------------------------------------
// 触发方式：定时触发器（每 30 分钟，见 cloudbaserc.json / config.json）
// 职责：
//   1. 批量验证所有待验证凭证（status: 'active'）
//   2. 更新凭证健康状态（isValid、consecutiveFails、status）
//   3. 连续失败 ≥ 5 次触发订阅消息告警
//   4. 更新驿站整体健康状态（stations.isHealthy）
//
// 验证方式：委托 fetch_proxy 的 verify action（action='verify'），
//           避免在两个云函数中重复实现加解密与 HTTP 抓取逻辑。
//
// 环境变量：
//   - COOKIE_ENCRYPTION_KEY：Cookie 加密密钥（由 fetch_proxy 使用，本函数不再需要）
//   - TEST_PHONE_SUFFIX：测试用的手机尾号（建议使用管理员自己的号）
//   - ALERT_TEMPLATE_ID：订阅消息模板 ID
//   - ALERT_OPENIDS：告警接收者 openid（逗号分隔）
// ---------------------------------------------------------------

const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')
const { aggregateStationHealth, nextFailState } = require('./core')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

const COLLECTION_CREDENTIALS = 'station_credentials'
const COLLECTION_STATIONS = 'stations'
const VALIDATION_INTERVAL_MS = 30 * 60 * 1000 // 30 分钟
const FAIL_THRESHOLD = 5                       // 5 次连续失败进入冷却
const DEFAULT_TEST_PHONE_SUFFIX = '0000'

// 委托 fetch_proxy 验证指定凭证
// 返回 { valid: boolean, reason?: string }；服务级异常也归为无效并附原因
async function verifyCredential(cred) {
  const testPhoneSuffix = String(process.env.TEST_PHONE_SUFFIX || '').trim() || DEFAULT_TEST_PHONE_SUFFIX
  const result = await cloud.callFunction({
    name: 'fetch_proxy',
    data: {
      action: 'verify',
      stationId: cred.stationId,
      credentialId: cred._id,
      phoneSuffix: testPhoneSuffix,
    },
  })

  if (result.errMsg !== 'cloud.callFunction:ok' || !result.result || !result.result.success) {
    return { valid: false, reason: (result.result && result.result.message) || '验证服务调用失败' }
  }
  const body = result.result.data || {}
  return {
    valid: body.valid === true,
    reason: body.valid === true ? '' : (body.reason || '凭证验证失败'),
  }
}

// 订阅消息告警（可选）：ALERT_TEMPLATE_ID + ALERT_OPENIDS，兼容 cainiao_config.notifyOpenids
async function notifyAdmin(stationId, message) {
  let templateId = String(process.env.ALERT_TEMPLATE_ID || '').trim()
  let openids = String(process.env.ALERT_OPENIDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)

  if (!templateId || openids.length === 0) {
    // 兼容既有配置：从 cainiao_config 集合 main 文档读取通知人
    try {
      const configRes = await db.collection('cainiao_config').doc('main').get()
      const notifyOpenids = configRes.data && configRes.data.notifyOpenids
      if (notifyOpenids) {
        openids = String(notifyOpenids)
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
      }
    } catch (err) {
      // 读取失败忽略，按未配置处理
    }
  }

  if (!templateId || openids.length === 0) {
    return { skipped: true, message: '未配置告警模板/接收人（ALERT_TEMPLATE_ID / ALERT_OPENIDS）' }
  }

  const results = []
  for (const openid of openids) {
    try {
      await cloud.openapi.subscribeMessage.send({
        touser: openid,
        templateId,
        page: 'pages/pickup/list/list',
        data: {
          thing1: { value: '凭证异常告警' },
          thing2: { value: String(message || '凭证异常').slice(0, 20) },
        },
      })
      results.push({ openid, ok: true })
    } catch (err) {
      console.error('[credential_keeper] 订阅消息发送失败:', openid, err)
      results.push({ openid, ok: false, message: err.errMsg || err.message || '发送失败' })
    }
  }
  return { skipped: false, results }
}

exports.main = async (event, context) => {
  const now = new Date()

  try {
    // 1. 批量获取所有待验证的活跃凭证（超过 30 分钟未验证）
    const credentials = await db.collection(COLLECTION_CREDENTIALS)
      .where({
        status: 'active',
        lastVerifyAt: _.lt(new Date(now - VALIDATION_INTERVAL_MS)),
      })
      .limit(100)
      .get()

    if (!credentials.data.length) {
      return success({ verified: 0, message: '没有需要验证的凭证' })
    }

    const results = []

    // 2. 逐个验证
    for (const cred of credentials.data) {
      try {
        const verifyResult = await verifyCredential(cred)

        if (verifyResult.valid) {
          // 3a. 验证通过：标记有效并清零连续失败
          await db.collection(COLLECTION_CREDENTIALS).doc(cred._id).update({
            data: {
              isValid: true,
              consecutiveFails: 0,
              lastVerifyAt: db.serverDate(),
              lastVerifyResult: 'ok',
              updatedAt: db.serverDate(),
            },
          })
          results.push({ credId: cred._id, stationId: cred.stationId, status: 'ok' })
        } else {
          // 3b. 验证失败：累加连续失败，达到阈值进入冷却并告警
          const { consecutiveFails: newFailCount, shouldCooldown } = nextFailState(
            cred.consecutiveFails,
            FAIL_THRESHOLD
          )

          await db.collection(COLLECTION_CREDENTIALS).doc(cred._id).update({
            data: {
              isValid: false,
              consecutiveFails: newFailCount,
              status: shouldCooldown ? 'cooldown' : 'active',
              lastVerifyAt: db.serverDate(),
              lastVerifyResult: 'fail',
              lastFailReason: verifyResult.reason,
              lastFailAt: db.serverDate(),
              updatedAt: db.serverDate(),
            },
          })

          if (shouldCooldown) {
            await notifyAdmin(cred.stationId, `凭证连续失败 ${newFailCount} 次，已进入冷却：${verifyResult.reason || ''}`)
          }

          results.push({
            credId: cred._id,
            stationId: cred.stationId,
            status: 'fail',
            cooldown: shouldCooldown,
            reason: verifyResult.reason,
          })
        }
      } catch (err) {
        // 单个凭证验证异常不影响其它凭证
        console.error('[credential_keeper] 凭证验证异常:', cred._id, err)
        results.push({
          credId: cred._id,
          stationId: cred.stationId,
          status: 'error',
          message: err.message,
        })
      }
    }

    // 4. 更新驿站整体健康状态
    for (const item of aggregateStationHealth(results)) {
      await db.collection(COLLECTION_STATIONS)
        .where({ stationId: item.stationId })
        .update({
          data: {
            isHealthy: item.isHealthy,
            updatedAt: db.serverDate(),
          },
        })
    }

    const successCount = results.filter((r) => r.status === 'ok').length
    const failCount = results.filter((r) => r.status === 'fail').length
    const errorCount = results.filter((r) => r.status === 'error').length

    return success({
      verified: credentials.data.length,
      successCount,
      failCount,
      errorCount,
      results,
    }, `验证完成：成功 ${successCount}，失败 ${failCount}，错误 ${errorCount}`)
  } catch (err) {
    console.error('[credential_keeper] 错误:', err)
    return fail(err.message || '服务器错误')
  }
}
