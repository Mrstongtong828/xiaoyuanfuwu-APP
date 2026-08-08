/**
 * CloudBase (腾讯云开发) 初始化与单例
 * -----------------------------------
 * 后台管理端使用 Web SDK，通过 CloudBase 用户会话访问云资源。
 *
 * 安全说明：
 *   1. 生产环境建议替换为管理员专属登录方式（用户名密码 / 微信扫码）
 *      并在云数据库安全规则中限制非管理员只读关键集合。
 *   2. 取件码导入、删除和批次管理统一走 pickup 云函数的管理员校验。
 */

import cloudbase from '@cloudbase/js-sdk'

const ENV_ID = 'cloudbase-d8gtw42z6fee2ec90'
const REGION = 'ap-shanghai'
const ACCESS_KEY = import.meta.env.VITE_CLOUDBASE_ACCESS_KEY || ''

let appInstance = null
let authInstance = null
let authPromise = null
let lastAuthRequiredNoticeAt = 0

export function getCloudApp() {
  if (appInstance) return appInstance
  appInstance = cloudbase.init({
    env: ENV_ID,
    region: REGION,
    ...(ACCESS_KEY ? { accessKey: ACCESS_KEY } : {}),
    auth: { detectSessionInUrl: true },
  })
  return appInstance
}

export function getCloudDb() {
  return getCloudApp().database()
}

export function getCloudCollection(name) {
  return getCloudDb().collection(name)
}

export function getCloudAuth() {
  if (authInstance) return authInstance
  authInstance = getCloudApp().auth({ persistence: 'local' })
  return authInstance
}

export function clearAdminLocalSession() {
  localStorage.removeItem('token')
  localStorage.removeItem('userInfo')
}

export async function getCloudSession() {
  const { data, error } = await getCloudAuth().getSession()
  if (error) throw new Error(error.message || '登录状态检查失败')
  return data?.session || null
}

function notifyAuthRequired(message) {
  clearAdminLocalSession()
  const now = Date.now()
  if (now - lastAuthRequiredNoticeAt < 1000) return
  lastAuthRequiredNoticeAt = now
  window.dispatchEvent(new CustomEvent('cloudbase:auth-required', {
    detail: { message },
  }))
}

/**
 * 调用云函数（Web SDK）
 * 兼容 CloudBase JS SDK v3 的返回格式
 * @param {string} name - 云函数名称
 * @param {object} data - 参数
 * @returns {Promise<object>} 云函数返回的业务响应 { success, data, message }
 */
export async function callCloudFunction(name, data = {}) {
  await ensureAuthenticated()
  // Web 端调用云函数时 getWXContext 无法识别用户身份，
  // 附带管理员 uid 供云函数鉴权（云函数仍会校验白名单/users 管理员记录）
  const currentUser = getCloudAuth().currentUser
  if (currentUser && currentUser.uid) {
    data = { ...data, __adminUid: currentUser.uid }
  }
  return callCloudFunctionRaw(name, data)
}

/**
 * 公开调用云函数（无需登录态）
 * 用于扫码登录等未认证场景
 */
export async function callCloudFunctionPublic(name, data = {}) {
  return callCloudFunctionRaw(name, data)
}

async function callCloudFunctionRaw(name, data) {
  const app = getCloudApp()
  try {
    const raw = await app.callFunction({ name, data })
    // CloudBase JS SDK v3 返回 { result: any, errMsg?: string }
    // 部分场景 result 可能为 undefined，需要兼容处理
    if (raw && typeof raw === 'object' && 'result' in raw) {
      if (raw.errMsg) {
        throw new Error(`云函数调用失败: ${raw.errMsg}`)
      }
      return raw.result
    }
    // 兜底：SDK 直接返回业务对象的情况
    return raw
  } catch (err) {
    console.error(`[CloudBase] 云函数 ${name} 调用失败`, err)
    throw new Error(err?.message || '云函数调用失败，请稍后重试')
  }
}

/**
 * 确保存在真实登录会话。环境已关闭匿名登录，不能用匿名态代替管理员认证。
 */
export async function ensureAuthenticated() {
  if (authPromise) return authPromise
  authPromise = (async () => {
    try {
      const session = await getCloudSession()
      if (session) return session
      const error = new Error('登录状态已失效，请重新登录')
      error.code = 'AUTH_REQUIRED'
      notifyAuthRequired(error.message)
      throw error
    } catch (err) {
      console.error('[CloudBase] 登录态校验失败', err)
      if (err.code !== 'AUTH_REQUIRED') {
        err.code = 'AUTH_REQUIRED'
        notifyAuthRequired(err.message || '登录状态已失效，请重新登录')
      }
      throw err
    } finally {
      authPromise = null
    }
  })()
  return authPromise
}

/**
 * 通用集合分页查询（兼容云数据库 API 语义）
 * @param {string} collectionName
 * @param {{ page?: number, pageSize?: number, filters?: Record<string, any>, sort?: Array<{key:string,direction:1|-1}> }} opts
 * @returns {{ list: any[], total: number }}
 */
/**
 * 批量换取云存储文件的临时 HTTPS 链接
 * 网页端 <img> 无法直接渲染 cloud:// fileID，需先换取临时链接
 * @param {string[]} fileIDs
 * @returns {Promise<Record<string, string>>} fileID -> tempFileURL
 */
export async function getTempFileURLs(fileIDs) {
  const ids = (fileIDs || []).filter((id) => typeof id === 'string' && id.startsWith('cloud://'))
  if (!ids.length) return {}
  await ensureAuthenticated()
  try {
    const res = await getCloudApp().getTempFileURL({ fileList: ids })
    const map = {}
    ;(res.fileList || []).forEach((item) => {
      if (item.fileID && item.tempFileURL) map[item.fileID] = item.tempFileURL
    })
    return map
  } catch (err) {
    console.warn('[cloudbase] 获取云存储临时链接失败:', err)
    return {}
  }
}

export async function queryPage(collectionName, opts = {}) {
  await ensureAuthenticated()

  const { page = 1, pageSize = 10, filters = {}, sort = [] } = opts
  const collection = getCloudCollection(collectionName)

  // 构建 where 查询条件（支持前缀模糊匹配）
  const where = {}
  const db = getCloudDb()
  const $ = db.command

  Object.entries(filters).forEach(([key, value]) => {
    if (value === '' || value === undefined || value === null) return
    if (key.endsWith('Like') && typeof value === 'string') {
      const realKey = key.slice(0, -4)
      where[realKey] = $.regex(new RegExp(value, 'i'))
    } else if (key.endsWith('Contains') && typeof value === 'string') {
      const realKey = key.slice(0, -8)
      where[realKey] = $.regex(new RegExp(value, 'i'))
    } else {
      where[key] = value
    }
  })

  let query = Object.keys(where).length ? collection.where(where) : collection

  const countRes = await query.count()
  const total = countRes.total ?? 0

  sort.forEach((s) => {
    query = query.orderBy(s.key, s.direction === -1 ? 'desc' : 'asc')
  })

  query = query.skip(Math.max(0, (page - 1) * pageSize)).limit(pageSize)
  const getRes = await query.get()
  const list = getRes.data || []

  return { list, total }
}

/**
 * 按条件更新一条文档（按 _id 或自定义主键）
 */
export async function updateDoc(collectionName, query, update) {
  await ensureAuthenticated()
  const collection = getCloudCollection(collectionName)
  const $ = getCloudDb().command
  const finalUpdate = update.$set ? update : { $set: update }
  const res = await collection.where(query).update(finalUpdate)
  return res.updated ?? 0
}

export async function deleteDoc(collectionName, query) {
  await ensureAuthenticated()
  const collection = getCloudCollection(collectionName)
  const res = await collection.where(query).remove()
  return res.deleted ?? 0
}

export { ENV_ID as CLOUD_ENV_ID, REGION as CLOUD_REGION }
