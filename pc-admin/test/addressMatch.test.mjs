import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const m = require('../校园小程序前端/cloudfunctions/pickup/addressMatch.js')

test('normalizeAddress：去空白标点、全角转半角、统一楼栋写法', () => {
  assert.equal(m.normalizeAddress('梅园3号楼502室'), '梅园3栋502')
  assert.equal(m.normalizeAddress('梅园3幢502'), '梅园3栋502')
  assert.equal(m.normalizeAddress('3楼502'), '3栋502')
  assert.equal(m.normalizeAddress('XX大学 梅园3号楼 502室 '), 'xx大学梅园3栋502')
  assert.equal(m.normalizeAddress('3号楼５０２号'), '3栋502')
})

test('matchAddress：包含关系 + 短串保护', () => {
  assert.equal(m.matchAddress('XX大学梅园3号楼502室', '梅园3栋502'), true)
  assert.equal(m.matchAddress('XX大学梅园3号楼502室', '梅园3栋501'), false)
  assert.equal(m.matchAddress('', '梅园3栋502'), false)
  assert.equal(m.matchAddress('梅园3栋502', '3栋502'), true)
  // 短串过短（<4）不匹配，避免误伤
  assert.equal(m.matchAddress('梅园3栋502', '栋'), false)
})

test('matchPackageToUser：手机号强匹配优先，地址兜底', () => {
  const user = { phoneVerified: true, phone: '13800138000', standardAddress: '梅园3栋502' }
  assert.deepEqual(
    m.matchPackageToUser({ phone: '13800138000', recipientAddress: '其他地址' }, user),
    { matched: true, reason: 'phone' }
  )
  assert.deepEqual(
    m.matchPackageToUser({ phone: '13900000000', recipientAddress: '梅园3号楼502室' }, user),
    { matched: true, reason: 'address' }
  )
  assert.deepEqual(
    m.matchPackageToUser({ phone: '13900000000', recipientAddress: '梅园3栋501' }, user),
    { matched: false, reason: null }
  )
  // 手机未验证：不能仅凭手机号放行，但地址仍可匹配
  const unverified = { phoneVerified: false, phone: '13800138000', standardAddress: '梅园3栋502' }
  assert.deepEqual(
    m.matchPackageToUser({ phone: '13800138000', recipientAddress: '' }, unverified),
    { matched: false, reason: null }
  )
  assert.deepEqual(
    m.matchPackageToUser({ phone: '13900000000', recipientAddress: '梅园3栋502' }, unverified),
    { matched: true, reason: 'address' }
  )
})

test('buildBindingSummary：绑定状态判断', () => {
  assert.equal(m.buildBindingSummary({ phone: '13800138000', phoneVerified: true, standardAddress: '3栋502' }).bound, true)
  assert.equal(m.buildBindingSummary({ phone: '13800138000' }).bound, false)
  assert.equal(m.buildBindingSummary({ standardAddress: '3栋502' }).bound, true)
  assert.equal(m.buildBindingSummary(null).bound, false)
})
