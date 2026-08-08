// cloudfunctions/sms/core.js
// 短信验证码核心纯逻辑（不含 wx-server-sdk，便于单测）
// ---------------------------------------------------------------------------
// 身份绑定替代方案：微信 OpenID + 手机号验证码 + 宿舍号（标准地址）
// 手机号验证码用于确认手机号归属，防止他人冒用尾号查询。
// 短信通道：腾讯云短信（SMS），未配置时进入开发模式（响应中直接返回验证码）。
// ---------------------------------------------------------------------------

const crypto = require('crypto')

const CODE_TTL_MS = 5 * 60 * 1000 // 验证码有效期 5 分钟
const RESEND_INTERVAL_MS = 60 * 1000 // 同一手机号 60 秒内不可重发
const HOURLY_LIMIT = 5 // 同一手机号每小时最多 5 条

const PURPOSE = ['login', 'query'] // 目前仅登录绑定场景使用

/** 生成 6 位数字验证码（可注入随机源便于测试） */
function generateCode(rng = crypto.randomInt) {
  return String(rng(0, 1000000)).padStart(6, '0')
}

/** 验证码输入格式校验 */
function isValidCode(code) {
  return /^\d{6}$/.test(String(code || ''))
}

/** 验证码哈希存储（避免明文落库） */
function hashCode(code) {
  return crypto.createHash('sha256').update(String(code), 'utf8').digest('hex')
}

/** 手机号校验 */
function isValidPhone(phone) {
  return /^1\d{10}$/.test(String(phone || '').replace(/\D/g, ''))
}

/** 计算过期时间 */
function computeExpiry(now = Date.now(), ttlMs = CODE_TTL_MS) {
  return now + ttlMs
}

/** 判断重发间隔是否已满足（距上次发送 >= intervalMs） */
function canResend(lastSentAt, now = Date.now(), intervalMs = RESEND_INTERVAL_MS) {
  if (!lastSentAt) return true
  return now - new Date(lastSentAt).getTime() >= intervalMs
}

/**
 * 计算某手机号当前可发送状态
 * @param {Array} recentRecords sms_codes 最近记录
 * @param {number} now
 * @returns {{ ok: boolean, message: string }}
 */
function evaluateSendPolicy(recentRecords, now = Date.now()) {
  const list = Array.isArray(recentRecords) ? recentRecords : []
  if (!list.length) return { ok: true, message: '' }
  const latest = list[0]
  if (!canResend(latest.createdAt, now)) {
    const waitSec = Math.ceil((RESEND_INTERVAL_MS - (now - new Date(latest.createdAt).getTime())) / 1000)
    return { ok: false, message: `发送过于频繁，请 ${waitSec} 秒后再试` }
  }
  if (list.length >= HOURLY_LIMIT) {
    return { ok: false, message: '该手机号发送次数过多，请 1 小时后再试' }
  }
  return { ok: true, message: '' }
}

/** 校验验证码（明文 -> 哈希比对） */
function verifyCodeRecord(record, code, now = Date.now()) {
  if (!record || record.used) return { ok: false, message: '验证码已失效，请重新获取' }
  if (!record.expiresAt || new Date(record.expiresAt).getTime() < now) {
    return { ok: false, message: '验证码已过期，请重新获取' }
  }
  if (record.codeHash !== hashCode(code)) return { ok: false, message: '验证码错误' }
  return { ok: true, message: '验证通过' }
}

module.exports = {
  CODE_TTL_MS,
  RESEND_INTERVAL_MS,
  HOURLY_LIMIT,
  PURPOSE,
  generateCode,
  isValidCode,
  hashCode,
  isValidPhone,
  computeExpiry,
  canResend,
  evaluateSendPolicy,
  verifyCodeRecord,
}
