import { ok, fail } from './_util'

const MOCK_ADMIN_USERNAME = import.meta.env.VITE_MOCK_ADMIN_USERNAME || 'admin'
const MOCK_ADMIN_PASSWORD = import.meta.env.VITE_MOCK_ADMIN_PASSWORD || 'admin123'

// 扫码登录会话存储
const scanSessions = new Map()

export function setupAuthMock(mock) {
  mock.onPost('/api/user/login').reply((config) => {
    const { username, password } = JSON.parse(config.data || '{}')
    if (username === MOCK_ADMIN_USERNAME && password === MOCK_ADMIN_PASSWORD) {
      return ok({
        token: 'mock-token-' + Date.now(),
        userInfo: {
          id: 1,
          username: 'admin',
          nickname: '超级管理员',
          avatar: '',
          roles: ['admin'],
        },
      }, '登录成功')
    }
    return fail('账号或密码错误')
  })

  mock.onPost('/api/user/logout').reply(() => ok(null, '退出成功'))

  mock.onGet('/api/user/info').reply(() =>
    ok({
      id: 1,
      username: 'admin',
      nickname: '超级管理员',
      avatar: '',
      roles: ['admin'],
    })
  )

  // ========== 微信扫码登录 Mock ==========

  // 生成扫码链接
  mock.onPost('/api/auth/wx-scan/generate').reply(() => {
    const sessionId = 'mock_scan_' + Date.now()
    scanSessions.set(sessionId, {
      status: 'pending',
      createdAt: Date.now(),
      expiresAt: Date.now() + 300000,
    })
    return ok({
      sessionId,
      scanUrl: `https://open.weixin.qq.com/connect/qrconnect?appid=wx_demo&redirect_uri=&state=${sessionId}`,
      expiresIn: 300,
    })
  })

  // 查询扫码状态
  mock.onGet(/\/api\/auth\/wx-scan\/status.*/).reply((config) => {
    const url = new URL(config.url, 'http://localhost')
    const sessionId = url.searchParams.get('sessionId')
    const session = scanSessions.get(sessionId)
    if (!session) {
      return fail('会话不存在或已过期')
    }
    if (Date.now() > session.expiresAt) {
      session.status = 'expired'
    }
    return ok({ status: session.status })
  })

  // 取消扫码
  mock.onPost('/api/auth/wx-scan/cancel').reply((config) => {
    const { sessionId } = JSON.parse(config.data || '{}')
    if (sessionId && scanSessions.has(sessionId)) {
      scanSessions.get(sessionId).status = 'cancelled'
    }
    return ok(null)
  })

  // 获取登录 token（扫码确认后调用）
  mock.onPost('/api/auth/wx-scan/token').reply((config) => {
    const { sessionId } = JSON.parse(config.data || '{}')
    const session = scanSessions.get(sessionId)
    if (!session) {
      return fail('会话不存在或已过期')
    }
    // Mock: 直接返回成功（实际流程需扫码确认后）
    return ok({
      token: 'mock-wx-token-' + Date.now(),
      userInfo: {
        id: 1,
        username: 'admin',
        nickname: '微信管理员',
        avatar: '',
        openid: 'mock_openid_' + Date.now(),
        role: 'admin',
        roles: ['admin'],
      },
    })
  })
}
