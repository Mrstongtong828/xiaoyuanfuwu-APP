import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { getCloudAuth, callCloudFunctionPublic } from '@/utils/cloudbase'

// 登录（账号密码 - 保留兼容）
export function login(data) {
  if (isCloudMode()) return cloudLogin(data)
  return request({
    url: '/user/login',
    method: 'post',
    data,
  })
}

async function cloudLogin({ username, password }) {
  const auth = getCloudAuth()
  const { data, error } = await auth.signInWithPassword({ username, password })
  if (error) throw new Error(error.message || '账号或密码错误')

  const session = data?.session
  let user = data?.user || session?.user
  if (!user) {
    const userResult = await auth.getUser()
    if (userResult.error) throw new Error(userResult.error.message || '用户信息读取失败')
    user = userResult.data?.user
  }
  if (!session || !user) throw new Error('登录未建立有效会话')

  return {
    success: true,
    data: {
      token: session.access_token || session.accessToken || '',
      userInfo: {
        id: user.uid || user.id || '',
        username: user.username || username,
        nickname: user.nickname || username,
        avatar: user.avatar_url || user.avatarUrl || '',
        roles: [],
      },
    },
    message: '登录成功',
  }
}

// ========== 微信扫码登录 ==========

// 生成扫码链接
export async function generateWxScan() {
  if (isCloudMode()) {
    const res = await callCloudFunctionPublic('admin-wx-login', { action: 'generateScan' })
    if (!res.success) throw new Error(res.message)
    return res.data
  }
  return request({ url: '/auth/wx-scan/generate', method: 'post' })
}

// 查询扫码状态
export async function queryWxScanStatus(sessionId) {
  if (isCloudMode()) {
    const res = await callCloudFunctionPublic('admin-wx-login', { action: 'queryStatus', data: { sessionId } })
    return res.data
  }
  return request({ url: '/auth/wx-scan/status', method: 'get', params: { sessionId } })
}

// 取消扫码
export async function cancelWxScan(sessionId) {
  if (isCloudMode()) {
    const res = await callCloudFunctionPublic('admin-wx-login', { action: 'cancelScan', data: { sessionId } })
    return res.success
  }
  return request({ url: '/auth/wx-scan/cancel', method: 'post', data: { sessionId } })
}

// 用 token 获取登录信息（扫码登录完成后调用）
export async function getWxLoginToken(sessionId) {
  if (isCloudMode()) {
    const res = await callCloudFunctionPublic('admin-wx-login', { action: 'getLoginToken', data: { sessionId } })
    if (!res.success) throw new Error(res.message)
    return res.data
  }
  return request({ url: '/auth/wx-scan/token', method: 'post', data: { sessionId } })
}

// ========== 通用接口 ==========

// 退出登录
export function logout() {
  if (isCloudMode()) return getCloudAuth().signOut()
  return request({ url: '/user/logout', method: 'post' })
}

// 获取当前用户信息
export function getUserInfo() {
  return request({ url: '/user/info', method: 'get' })
}
