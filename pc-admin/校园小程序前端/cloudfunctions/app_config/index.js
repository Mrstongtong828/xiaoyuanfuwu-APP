// cloudfunctions/app_config/index.js
// 新手引导与数据标准化 云函数
//   get  -> 小程序端读取（标准地址前缀 + 隐私号教程），公开
//   save -> 后台保存配置（管理员）
const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')
const core = require('./core')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const COLLECTION = 'app_config'
const CONFIG_ID = 'main'
const USERS_COLLECTION = 'users'

function getAdminAllowlist() {
  return String(
    process.env.MEMBERSHIP_ADMIN_IDS ||
    process.env.PICKUP_ADMIN_IDS ||
    process.env.PICKUP_ADMIN_OPENIDS ||
    ''
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

async function assertAdmin(callerId) {
  if (!callerId) throw new Error('请先登录后再操作')
  if (getAdminAllowlist().includes(callerId)) return
  const openidResult = await db.collection(USERS_COLLECTION)
    .where({ _openid: callerId, role: 'admin', status: 'active' })
    .limit(1)
    .get()
  if (openidResult.data.length) return
  const uidResult = await db.collection(USERS_COLLECTION)
    .where({ uid: callerId, role: 'admin', status: 'active' })
    .limit(1)
    .get()
  if (!uidResult.data.length) throw new Error('当前账号没有配置管理权限')
}

async function readConfig() {
  try {
    const res = await db.collection(COLLECTION).doc(CONFIG_ID).get()
    return core.normalizeConfig(res.data || {})
  } catch (err) {
    return core.normalizeConfig({})
  }
}

exports.main = async (event) => {
  const { action, data = {} } = event
  const { OPENID, UID } = cloud.getWXContext()
  const callerId = OPENID || UID || String(event?.__adminUid || '')

  try {
    switch (action) {
      case 'get': {
        const cfg = await readConfig()
        return success(cfg)
      }

      case 'save': {
        await assertAdmin(callerId)
        const normalized = core.normalizeConfig({
          addressPrefix: data?.addressPrefix,
          privacyGuide: data?.privacyGuide,
        })
        const payload = {
          ...normalized,
          updatedAt: db.serverDate(),
          updatedBy: callerId,
        }
        try {
          await db.collection(COLLECTION).doc(CONFIG_ID).set({ data: payload })
        } catch (err) {
          await db.collection(COLLECTION).add({ data: { _id: CONFIG_ID, ...payload } })
        }
        return success(normalized, '配置已保存')
      }

      default:
        return fail(`未知的 action: ${action}`)
    }
  } catch (err) {
    console.error('[app_config] 云函数错误:', err)
    return fail(err.message || '服务器错误')
  }
}
