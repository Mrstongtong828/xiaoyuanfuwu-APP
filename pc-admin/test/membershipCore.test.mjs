import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const core = require('../校园小程序前端/cloudfunctions/membership/core.js')

test('默认套餐：9.9 元/年、29.9 元/4年', () => {
  assert.equal(core.DEFAULT_PLANS.length, 2)
  const year = core.DEFAULT_PLANS.find((p) => p.id === 'year')
  const college = core.DEFAULT_PLANS.find((p) => p.id === 'college4')
  assert.equal(year.amount, 9.9)
  assert.equal(year.days, 365)
  assert.equal(college.amount, 29.9)
  assert.equal(college.days, 1460) // 4 年
})

test('normalizePlans：非法/重复项被过滤，空输入回退默认', () => {
  assert.deepEqual(core.normalizePlans(null), core.DEFAULT_PLANS)
  assert.deepEqual(core.normalizePlans([]), core.DEFAULT_PLANS)
  const cleaned = core.normalizePlans([
    { id: 'a', name: 'A', amount: 5.555, days: 30, desc: '', badge: '' },
    { id: 'a', name: '重复A', amount: 1, days: 1 }, // 重复 id 被丢弃
    { id: '', name: '无id', amount: 1, days: 1 }, // 无 id 被丢弃
    { id: 'b', name: 'B', amount: 10, days: 0 }, // 天数非法被丢弃
  ])
  assert.equal(cleaned.length, 1)
  assert.equal(cleaned[0].amount, 5.56) // 金额保留 2 位
  assert.equal(cleaned[0].days, 30)
})

test('validatePlans：严格校验套餐 ID、重复项、金额和天数', () => {
  assert.equal(core.validatePlans(core.DEFAULT_PLANS), null)
  assert.match(core.validatePlans([]), /至少/)
  assert.match(core.validatePlans([{ id: '1bad', name: '套餐', amount: 1, days: 30 }]), /ID/)
  assert.match(core.validatePlans([
    { id: 'year', name: 'A', amount: 1, days: 30 },
    { id: 'year', name: 'B', amount: 2, days: 60 },
  ]), /重复/)
  assert.match(core.validatePlans([{ id: 'year', name: '套餐', amount: -1, days: 30 }]), /金额/)
})

test('getMembershipStatus：区分普通、过期、临期与有效会员', () => {
  const now = new Date('2026-08-06T00:00:00Z').getTime()
  assert.equal(core.getMembershipStatus({}, now), 'none')
  assert.equal(core.getMembershipStatus({ isVip: true, vipExpireAt: '2026-08-01' }, now), 'expired')
  assert.equal(core.getMembershipStatus({ isVip: true, vipExpireAt: '2026-08-10' }, now), 'expiring7')
  assert.equal(core.getMembershipStatus({ isVip: true, vipExpireAt: '2026-08-26' }, now), 'expiring30')
  assert.equal(core.getMembershipStatus({ isVip: true, vipExpireAt: '2027-08-26' }, now), 'active')
})

test('isValidQrCodeUrl：仅允许 HTTPS 与 cloud 文件地址', () => {
  assert.equal(core.isValidQrCodeUrl(''), true)
  assert.equal(core.isValidQrCodeUrl('https://example.com/pay.png'), true)
  assert.equal(core.isValidQrCodeUrl('cloud://env/file.png'), true)
  assert.equal(core.isValidQrCodeUrl('http://example.com/pay.png'), false)
})

test('computeVipExpiry：无会员从当前时间起算，有会员从到期时间顺延', () => {
  const now = new Date('2026-08-06T00:00:00Z').getTime()
  const fromScratch = core.computeVipExpiry(null, 365, now)
  assert.equal(fromScratch.getTime(), now + 365 * core.DAY_MS)

  const future = new Date('2026-09-01T00:00:00Z')
  const extended = core.computeVipExpiry(future, 365, now)
  assert.equal(extended.getTime(), future.getTime() + 365 * core.DAY_MS)

  // 已过期的到期时间视为从当前时间起算
  const past = new Date('2026-01-01T00:00:00Z')
  const renewed = core.computeVipExpiry(past, 30, now)
  assert.equal(renewed.getTime(), now + 30 * core.DAY_MS)
})

test('isVipActive：未开通/已过期/未到期', () => {
  const now = new Date('2026-08-06T00:00:00Z').getTime()
  assert.equal(core.isVipActive(null, now), false)
  assert.equal(core.isVipActive({ isVip: false }, now), false)
  assert.equal(core.isVipActive({ isVip: true, vipExpireAt: new Date('2026-01-01') }, now), false)
  assert.equal(core.isVipActive({ isVip: true, vipExpireAt: new Date('2027-01-01') }, now), true)
})

test('computeRemainingQuota：总/已用/剩余', () => {
  assert.deepEqual(core.computeRemainingQuota({ freeQuotaTotal: 10, freeQuotaUsed: 3 }), { total: 10, used: 3, remaining: 7 })
  assert.deepEqual(core.computeRemainingQuota({}), { total: 0, used: 0, remaining: 0 })
  // 已用超过总次数时剩余不为负
  assert.equal(core.computeRemainingQuota({ freeQuotaTotal: 10, freeQuotaUsed: 99 }).remaining, 0)
})

test('buildOrderNo：格式 M + 14 位时间戳 + 3 位随机', () => {
  const no = core.buildOrderNo(new Date('2026-08-06T15:30:00Z').getTime())
  assert.match(no, /^M\d{14}[A-Z0-9]{3}$/)
})

test('validateOrderInput：套餐与手机号校验', () => {
  assert.equal(core.validateOrderInput({ planId: 'year', phone: '13800138000' }, core.DEFAULT_PLANS), null)
  assert.match(core.validateOrderInput({ planId: 'nope', phone: '13800138000' }, core.DEFAULT_PLANS), /套餐/)
  assert.match(core.validateOrderInput({ planId: 'year', phone: '123' }, core.DEFAULT_PLANS), /手机号/)
})

test('手机号工具：归一化/校验/脱敏', () => {
  assert.equal(core.normalizePhone('138-0013-8000'), '13800138000')
  assert.equal(core.isValidPhone('13800138000'), true)
  assert.equal(core.isValidPhone('2380013800'), false)
  assert.equal(core.maskPhone('13800138000'), '138****8000')
})

test('buildMembershipSummary：会员与免费额度汇总', () => {
  const now = new Date('2026-08-06T00:00:00Z').getTime()
  const vip = core.buildMembershipSummary(
    { isVip: true, vipExpireAt: new Date('2027-01-01'), freeQuotaTotal: 10, freeQuotaUsed: 2 },
    now
  )
  assert.equal(vip.isVip, true)
  assert.equal(vip.freeQuotaRemaining, 8)
  const normal = core.buildMembershipSummary({ freeQuotaTotal: 10, freeQuotaUsed: 10 }, now)
  assert.equal(normal.isVip, false)
  assert.equal(normal.vipExpireAt, null)
  assert.equal(normal.freeQuotaRemaining, 0)
})

test('truncate / formatAmount 边界', () => {
  assert.equal(core.truncate('x'.repeat(300), 200).length, 200)
  assert.equal(core.formatAmount(-5), 0)
  assert.equal(core.formatAmount('abc'), 0)
  assert.equal(core.formatAmount(12.345), 12.35)
})
