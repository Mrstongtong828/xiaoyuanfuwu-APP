import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const core = require('../校园小程序前端/cloudfunctions/sms/core.js')

test('generateCode：6 位数字，可注入随机源', () => {
  const code = core.generateCode(() => 123)
  assert.equal(code, '000123')
  assert.match(core.generateCode(), /^\d{6}$/)
})

test('isValidCode / isValidPhone', () => {
  assert.equal(core.isValidCode('123456'), true)
  assert.equal(core.isValidCode('12345'), false)
  assert.equal(core.isValidPhone('13800138000'), true)
  assert.equal(core.isValidPhone('2380013800'), false)
})

test('hashCode：哈希存储且不可逆比对', () => {
  const h = core.hashCode('123456')
  assert.equal(h, core.hashCode('123456'))
  assert.notEqual(h, core.hashCode('654321'))
  assert.match(h, /^[a-f0-9]{64}$/)
})

test('computeExpiry / canResend', () => {
  const now = Date.now()
  assert.equal(core.computeExpiry(now), now + core.CODE_TTL_MS)
  assert.equal(core.canResend(new Date(now - 70 * 1000), now), true)
  assert.equal(core.canResend(new Date(now - 10 * 1000), now), false)
})

test('evaluateSendPolicy：60s 重发限制 + 每小时上限', () => {
  const now = Date.now()
  assert.deepEqual(core.evaluateSendPolicy([], now), { ok: true, message: '' })
  const recent = [
    { createdAt: new Date(now - 10 * 1000) },
  ]
  assert.equal(core.evaluateSendPolicy(recent, now).ok, false)
  const old = [{ createdAt: new Date(now - 120 * 1000) }]
  assert.equal(core.evaluateSendPolicy(old, now).ok, true)
  const many = Array.from({ length: core.HOURLY_LIMIT }, (_, i) => ({ createdAt: new Date(now - i * 60 * 1000 - 70 * 1000) }))
  assert.equal(core.evaluateSendPolicy(many, now).ok, false)
})

test('verifyCodeRecord：哈希比对/过期/已用', () => {
  const now = Date.now()
  const record = { codeHash: core.hashCode('123456'), expiresAt: now + 60000, used: false }
  assert.equal(core.verifyCodeRecord(record, '123456', now).ok, true)
  assert.equal(core.verifyCodeRecord(record, '000000', now).ok, false)
  assert.equal(core.verifyCodeRecord({ ...record, used: true }, '123456', now).ok, false)
  assert.equal(core.verifyCodeRecord({ ...record, expiresAt: now - 1000 }, '123456', now).ok, false)
})
