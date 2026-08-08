// cloudfunctions/admin-wx-login/index.js
const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const https = require('https')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

// 微信开放平台配置（需在云函数环境变量中配置）
const WX_APPID = process.env.WX_ADMIN_APPID || process.env.WX_APPID || ''
const WX_SECRET = process.env.WX_ADMIN_SECRET || process.env.WX_APPSECRET || ''
const REDIRECT_URI = process.env.WX_ADMIN_REDIRECT_URI || ''

// 扫码状态常量
const STATUS = {
  PENDING: 'pending',       // 待扫码
  SCANNED: 'scanned',       // 已扫码待确认
  CONFIRMED: 'confirmed',   // 已确认登录
  EXPIRED: 'expired',       // 已过期
  CANCELLED: 'cancelled',   // 已取消
}

// Token 有效期
const SCAN_EXPIRE_MS = 5 * 60 * 1000   // 扫码链接 5 分钟有效
const TOKEN_EXPIRE_MS = 7 * 24 * 60 * 60 * 1000  // 登录 token 7 天有效

exports.main = async (event) => {
  const action = event.action || 'generateScan'

  switch (action) {
    case 'generateScan':
      return generateScanCode(event)
    case 'queryStatus':
      return queryScanStatus(event)
    case 'confirmLogin':
      return confirmLogin(event)
    case 'wxCallback':
      return handleWxCallback(event)
    case 'cancelScan':
      return cancelScan(event)
    case 'getLoginToken':
      return getLoginToken(event)
    default:
      return { success: false, message: `未知的 action: ${action}` }
  }
}

/**
 * 生成扫码链接
 * 前端调用此接口获取扫码二维码
 */
async function generateScanCode(event) {
  try {
    if (!WX_APPID || !REDIRECT_URI) {
      return {
        success: false,
        message: '微信登录配置不完整，请联系管理员配置 APPID 和回调地址',
      }
    }

    // 生成唯一 sessionId
    const sessionId = crypto.randomUUID()
    const state = crypto.randomBytes(16).toString('hex')

    // 构建微信扫码链接
    // 文档: https://developers.weixin.qq.com/doc/oplatform/Websiteapp/微信扫码登录/
    const scanUrl = 'https://open.weixin.qq.com/connect/qrconnect'
      + `?appid=${WX_APPID}`
      + `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`
      + '&response_type=code'
      + '&scope=snsapi_login'
      + `&state=${state}`
      + '#wechat_redirect'

    // 保存扫码记录到数据库
    const now = db.serverDate()
    const expireAt = new Date(Date.now() + SCAN_EXPIRE_MS)

    await db.collection('admin_scan_sessions').add({
      data: {
        sessionId,
        state,
        status: STATUS.PENDING,
        scanUrl,
        code: null,
        openid: null,
        nickname: null,
        avatar: null,
        token: null,
        expireAt,
        createdAt: now,
        updatedAt: now,
      },
    })

    return {
      success: true,
      data: {
        sessionId,
        scanUrl,
        expiresIn: Math.floor(SCAN_EXPIRE_MS / 1000),
      },
    }
  } catch (err) {
    console.error('生成扫码链接失败:', err)
    return { success: false, message: '生成扫码链接失败: ' + err.message }
  }
}

/**
 * 查询扫码状态
 * 前端轮询此接口获取扫码进度
 */
async function queryScanStatus(event) {
  const { sessionId } = event
  if (!sessionId) return { success: false, message: '缺少 sessionId' }

  try {
    const res = await db.collection('admin_scan_sessions')
      .where({ sessionId })
      .get()

    if (res.data.length === 0) {
      return { success: false, message: '扫码记录不存在' }
    }

    const session = res.data[0]

    // 检查是否过期
    if (session.status === STATUS.PENDING && new Date() > new Date(session.expireAt)) {
      await db.collection('admin_scan_sessions').doc(session._id).update({
        data: { status: STATUS.EXPIRED, updatedAt: db.serverDate() },
      })
      return {
        success: true,
        data: { status: STATUS.EXPIRED, message: '扫码已过期，请刷新重试' },
      }
    }

    return {
      success: true,
      data: {
        status: session.status,
        sessionId: session.sessionId,
        // 已确认时返回登录信息
        ...(session.status === STATUS.CONFIRMED ? {
          token: session.token,
          userInfo: {
            nickname: session.nickname,
            avatar: session.avatar,
            openid: session.openid,
          },
        } : {}),
      },
    }
  } catch (err) {
    console.error('查询扫码状态失败:', err)
    return { success: false, message: '查询失败: ' + err.message }
  }
}

/**
 * 处理微信回调
 * 微信扫码后会重定向到 REDIRECT_URI?code=xxx&state=xxx
 * 需要用 code 换取 access_token 和 openid
 */
async function handleWxCallback(event) {
  const { code, state } = event
  if (!code) return { success: false, message: '缺少 code 参数' }

  try {
    // 用 code 换取 access_token
    const tokenRes = await requestWxApi(
      'https://api.weixin.qq.com/sns/oauth2/access_token',
      `appid=${WX_APPID}&secret=${WX_SECRET}&code=${code}&grant_type=authorization_code`
    )

    if (tokenRes.errcode) {
      console.error('微信接口错误:', tokenRes)
      return { success: false, message: '微信授权失败: ' + tokenRes.errmsg }
    }

    const openid = tokenRes.openid
    const accessToken = tokenRes.access_token

    // 获取用户信息
    const userRes = await requestWxApi(
      'https://api.weixin.qq.com/sns/userinfo',
      `access_token=${accessToken}&openid=${openid}&lang=zh_CN`
    )

    if (userRes.errcode) {
      console.error('获取用户信息失败:', userRes)
      return { success: false, message: '获取用户信息失败: ' + userRes.errmsg }
    }

    // 根据 state 查找对应的扫码记录
    const scanRes = await db.collection('admin_scan_sessions')
      .where({ state })
      .get()

    if (scanRes.data.length === 0) {
      return { success: false, message: '扫码记录不存在或已过期' }
    }

    const session = scanRes.data[0]

    // 检查用户是否是管理员
    const adminRes = await db.collection('admin_users')
      .where({ openid, status: 'active' })
      .get()

    if (adminRes.data.length === 0) {
      // 非管理员，记录日志并返回拒绝
      await db.collection('admin_login_logs').add({
        data: {
          openid,
          nickname: userRes.nickname,
          action: 'rejected',
          reason: '非管理员账户',
          createdAt: db.serverDate(),
        },
      })
      return {
        success: false,
        message: `微信用户 ${userRes.nickname} 不是管理员，无法登录`,
      }
    }

    // 生成登录 token
    const token = crypto.randomBytes(32).toString('hex')
    const expireAt = new Date(Date.now() + TOKEN_EXPIRE_MS)

    // 更新扫码记录
    await db.collection('admin_scan_sessions').doc(session._id).update({
      data: {
        status: STATUS.CONFIRMED,
        code,
        openid,
        nickname: userRes.nickname,
        avatar: userRes.headimgurl,
        token,
        expireAt,
        updatedAt: db.serverDate(),
      },
    })

    // 记录登录日志
    await db.collection('admin_login_logs').add({
      data: {
        openid,
        nickname: userRes.nickname,
        action: 'login',
        source: 'wechat_scan',
        createdAt: db.serverDate(),
      },
    })

    return {
      success: true,
      data: {
        message: '扫码登录成功，请返回管理后台',
      },
    }
  } catch (err) {
    console.error('处理微信回调失败:', err)
    return { success: false, message: '处理失败: ' + err.message }
  }
}

/**
 * 确认登录（管理员在小程序端确认后）
 */
async function confirmLogin(event) {
  const { sessionId, confirmCode } = event
  if (!sessionId) return { success: false, message: '缺少 sessionId' }

  try {
    const res = await db.collection('admin_scan_sessions')
      .where({ sessionId })
      .get()

    if (res.data.length === 0) {
      return { success: false, message: '扫码记录不存在' }
    }

    const session = res.data[0]
    if (session.status === STATUS.CONFIRMED) {
      return { success: true, data: { token: session.token } }
    }

    return {
      success: false,
      message: `当前状态: ${session.status}，请先完成微信扫码`,
    }
  } catch (err) {
    return { success: false, message: '确认失败: ' + err.message }
  }
}

/**
 * 取消扫码
 */
async function cancelScan(event) {
  const { sessionId } = event
  if (!sessionId) return { success: false, message: '缺少 sessionId' }

  try {
    await db.collection('admin_scan_sessions')
      .where({ sessionId, status: _.in([STATUS.PENDING, STATUS.SCANNED]) })
      .update({
        data: { status: STATUS.CANCELLED, updatedAt: db.serverDate() },
      })

    return { success: true, message: '已取消' }
  } catch (err) {
    return { success: false, message: '取消失败: ' + err.message }
  }
}

/**
 * 获取登录 token
 */
async function getLoginToken(event) {
  const { sessionId } = event
  if (!sessionId) return { success: false, message: '缺少 sessionId' }

  try {
    const res = await db.collection('admin_scan_sessions')
      .where({ sessionId, status: STATUS.CONFIRMED })
      .get()

    if (res.data.length === 0) {
      return { success: false, message: '未找到已确认的登录记录' }
    }

    const session = res.data[0]
    if (new Date() > new Date(session.expireAt)) {
      return { success: false, message: '登录已过期，请重新扫码' }
    }

    return {
      success: true,
      data: {
        token: session.token,
        userInfo: {
          nickname: session.nickname,
          avatar: session.avatar,
          openid: session.openid,
        },
      },
    }
  } catch (err) {
    return { success: false, message: '获取 token 失败: ' + err.message }
  }
}

/**
 * HTTP 请求微信 API
 */
function requestWxApi(path, query) {
  return new Promise((resolve, reject) => {
    const url = `${path}?${query}`
    const options = {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    }

    const req = https.request(url, options, (res) => {
      let data = ''
      res.on('data', (chunk) => (data += chunk))
      res.on('end', () => {
        try {
          resolve(JSON.parse(data))
        } catch (e) {
          reject(new Error('解析响应失败: ' + data))
        }
      })
    })

    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    req.setTimeout(10000)
    req.end()
  })
}
