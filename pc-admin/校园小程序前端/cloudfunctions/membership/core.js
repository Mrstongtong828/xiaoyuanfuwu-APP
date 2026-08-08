// cloudfunctions/membership/core.js
// 会员与计费系统（半自动模式）核心纯逻辑
// ---------------------------------------------------------------------------
// 不含 wx-server-sdk 依赖，方便本地单测（test/membershipCore.test.js）。
// 业务方案：
//   - 免费额度：新用户绑定后自动发放 freeQuotaTotal 次免费查询权益（默认 10）。
//   - 会员定价：9.9 元/年（365 天），29.9 元/4 年（1460 天，锁定大学本科生命周期）。
//   - 支付方式（半自动/手动）：小程序展示收款码/客服企业微信，用户转账并备注手机号，
//     提交“充值审核”订单，运营人员在后台核对账单后手动开通/延长会员。
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000

// 默认会员套餐（后台可在 membership_config 中覆盖）
const DEFAULT_PLANS = [
  {
    id: 'year',
    name: '年度会员',
    amount: 9.9,
    days: 365,
    desc: '全年无限次查询',
    badge: '1年',
  },
  {
    id: 'college4',
    name: '4年会员',
    amount: 29.9,
    days: 1460,
    desc: '锁定大学本科生命周期',
    badge: '本科4年',
  },
]

const DEFAULT_FREE_QUOTA_TOTAL = 10

const ORDER_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
}

// ---------- 工具 ----------

/** 数字金额保留 2 位小数 */
function formatAmount(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.round(num * 100) / 100
}

/** 手机号归一化：仅保留数字，最多 20 位 */
function normalizePhone(value) {
  return String(value || '').replace(/\D/g, '').slice(0, 20)
}

/** 中国大陆手机号校验（11 位、1 开头） */
function isValidPhone(phone) {
  return /^1\d{10}$/.test(normalizePhone(phone))
}

/** 手机号脱敏展示 138****1234 */
function maskPhone(phone) {
  const value = normalizePhone(phone)
  if (value.length < 7) return value
  return value.slice(0, 3) + '****' + value.slice(-4)
}

/** 字符串截断 */
function truncate(value, max = 200) {
  return String(value || '').slice(0, max)
}

/** 校验并规范化套餐数组 */
function normalizePlans(plans) {
  if (!Array.isArray(plans) || plans.length === 0) return DEFAULT_PLANS.map((p) => ({ ...p }))
  const seen = new Set()
  const result = []
  for (const raw of plans) {
    const id = String(raw && raw.id || '').trim()
    const name = String(raw && raw.name || '').trim()
    const amount = formatAmount(raw && raw.amount)
    const days = Math.floor(Number(raw && raw.days))
    if (!id || !name || !Number.isFinite(days) || days <= 0) continue
    if (seen.has(id)) continue
    seen.add(id)
    result.push({
      id,
      name,
      amount,
      days,
      desc: String(raw.desc || '').slice(0, 60),
      badge: String(raw.badge || '').slice(0, 20),
    })
  }
  return result.length ? result : DEFAULT_PLANS.map((p) => ({ ...p }))
}

/** 保存前严格校验套餐，避免后台配置被静默替换为默认值 */
function validatePlans(plans) {
  if (!Array.isArray(plans) || plans.length === 0) return '请至少配置一个会员套餐'
  const seen = new Set()
  for (const raw of plans) {
    const id = String(raw && raw.id || '').trim()
    const name = String(raw && raw.name || '').trim()
    const amount = Number(raw && raw.amount)
    const days = Number(raw && raw.days)
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{1,31}$/.test(id)) return '套餐 ID 需以字母开头，仅包含字母、数字、下划线或短横线'
    if (seen.has(id)) return `套餐 ID「${id}」重复`
    if (!name) return '套餐名称不能为空'
    if (!Number.isFinite(amount) || amount < 0 || amount > 99999) return `套餐「${name}」金额不合法`
    if (!Number.isInteger(days) || days <= 0 || days > 36500) return `套餐「${name}」天数须为正整数`
    seen.add(id)
  }
  return null
}

/** 收款码支持空值、HTTPS 地址或 CloudBase 文件 ID */
function isValidQrCodeUrl(value) {
  const url = String(value || '').trim()
  return !url || url.startsWith('https://') || url.startsWith('cloud://')
}

/** 根据套餐 id 查找套餐 */
function findPlan(plans, planId) {
  const id = String(planId || '').trim()
  return (plans || []).find((p) => p.id === id) || null
}

/**
 * 计算开通会员后的到期时间
 * @param {Date|number|string|null|undefined} currentExpireAt 当前到期时间（无则 null）
 * @param {number} days 增加天数
 * @param {number} [now] 当前时间戳，便于测试注入
 * @returns {Date}
 */
function computeVipExpiry(currentExpireAt, days, now = Date.now()) {
  const base = currentExpireAt ? new Date(currentExpireAt).getTime() : now
  const validBase = Number.isFinite(base) && base > now ? base : now
  return new Date(validBase + days * DAY_MS)
}

/** 会员是否有效 */
function isVipActive(user, now = Date.now()) {
  if (!user || user.isVip !== true) return false
  const expireAt = user.vipExpireAt ? new Date(user.vipExpireAt).getTime() : 0
  return Number.isFinite(expireAt) && expireAt > now
}

/** 运营侧会员到期状态 */
function getMembershipStatus(user, now = Date.now()) {
  if (!user || user.isVip !== true) return 'none'
  const expireAt = user.vipExpireAt ? new Date(user.vipExpireAt).getTime() : 0
  if (!Number.isFinite(expireAt) || expireAt <= now) return 'expired'
  const remainingDays = Math.ceil((expireAt - now) / DAY_MS)
  if (remainingDays <= 7) return 'expiring7'
  if (remainingDays <= 30) return 'expiring30'
  return 'active'
}

/** 免费额度剩余 */
function computeRemainingQuota(user) {
  const total = Math.max(0, Math.floor(Number(user && user.freeQuotaTotal) || 0))
  const used = Math.max(0, Math.floor(Number(user && user.freeQuotaUsed) || 0))
  return { total, used, remaining: Math.max(0, total - used) }
}

/**
 * 生成充值审核单号，如 M20260806153012A3B
 * @param {number} [now] 时间戳
 */
function buildOrderNo(now = Date.now()) {
  const d = new Date(now)
  const pad = (n) => String(n).padStart(2, '0')
  const suffix = Math.random().toString(36).slice(2, 5).toUpperCase()
  return `M${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${suffix}`
}

/** 下单前校验（返回错误文案或 null） */
function validateOrderInput({ planId, phone }, plans) {
  if (!findPlan(plans, planId)) return '请选择有效的会员套餐'
  if (!isValidPhone(phone)) return '请填写正确的 11 位手机号（用于核对转账备注）'
  return null
}

/** 会员状态汇总（小程序端展示用） */
function buildMembershipSummary(user, now = Date.now()) {
  const quota = computeRemainingQuota(user)
  return {
    isVip: isVipActive(user, now),
    vipExpireAt: isVipActive(user, now) && user.vipExpireAt ? user.vipExpireAt : null,
    freeQuotaTotal: quota.total,
    freeQuotaUsed: quota.used,
    freeQuotaRemaining: quota.remaining,
  }
}

module.exports = {
  DAY_MS,
  DEFAULT_PLANS,
  DEFAULT_FREE_QUOTA_TOTAL,
  ORDER_STATUS,
  formatAmount,
  normalizePhone,
  isValidPhone,
  maskPhone,
  truncate,
  normalizePlans,
  validatePlans,
  isValidQrCodeUrl,
  findPlan,
  computeVipExpiry,
  isVipActive,
  getMembershipStatus,
  computeRemainingQuota,
  buildOrderNo,
  validateOrderInput,
  buildMembershipSummary,
}
