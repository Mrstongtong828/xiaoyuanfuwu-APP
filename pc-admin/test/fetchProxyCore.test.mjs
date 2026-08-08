import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const core = require('../校园小程序前端/cloudfunctions/fetch_proxy/core.js')

// ---------- 测试用假数据库 ----------
function makeCommand() {
  return {
    gt: (v) => ({ __gt: v }),
    lt: (v) => ({ __lt: v }),
    inc: (n) => ({ __inc: n }),
  }
}

function matches(doc, cond) {
  if (!cond) return true
  return Object.entries(cond).every(([key, value]) => {
    if (value && typeof value === 'object' && '__gt' in value) return (doc[key] || 0) > value.__gt
    if (value && typeof value === 'object' && '__lt' in value) return (doc[key] ?? Infinity) < value.__lt
    return doc[key] === value
  })
}

function applyUpdate(doc, data) {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object' && '__inc' in value) {
      doc[key] = (Number(doc[key]) || 0) + value.__inc
    } else {
      doc[key] = value
    }
  }
}

function createFakeDb({ credentials = [] } = {}) {
  const state = { whereCalls: [], orderByCalls: [], limitCalls: [], docGetCalls: [], updateCalls: [], addCalls: [] }
  const collection = (name) => {
    const query = {
      where(cond) {
        state.whereCalls.push({ collection: name, cond })
        query._cond = cond
        return query
      },
      orderBy(field, dir) {
        state.orderByCalls.push({ collection: name, field, dir })
        return query
      },
      limit(n) {
        state.limitCalls.push({ collection: name, n })
        return query
      },
      async get() {
        return { data: credentials.filter((doc) => matches(doc, query._cond)) }
      },
      async add({ data }) {
        state.addCalls.push({ collection: name, data })
        return { _id: `auto_${state.addCalls.length}` }
      },
      doc(id) {
        return {
          async get() {
            state.docGetCalls.push({ collection: name, id })
            return { data: credentials.find((doc) => doc._id === id) || null }
          },
          async update({ data }) {
            state.updateCalls.push({ collection: name, id, data })
            const found = credentials.find((doc) => doc._id === id)
            if (found) applyUpdate(found, data)
            return { stats: { updated: found ? 1 : 0 } }
          },
          async set({ data }) {
            state.updateCalls.push({ collection: name, id, data, mode: 'set' })
            const found = credentials.find((doc) => doc._id === id)
            if (found) applyUpdate(found, data)
            return { stats: { updated: found ? 1 : 0 } }
          },
        }
      },
    }
    return query
  }
  return { db: { collection, command: makeCommand() }, state, credentials }
}

// ---------- 测试 ----------

test('AES-256-GCM cookie 加密/解密往返一致', () => {
  process.env.COOKIE_ENCRYPTION_KEY = 'a'.repeat(64) // 32 字节
  const plain = 'cookieA=1; cookieB=2; session=abc123'
  const encrypted = core.encryptCookie(plain)
  assert.equal(typeof encrypted, 'string')
  assert.equal(encrypted.split(':').length, 3)
  assert.equal(core.decryptCookie(encrypted), plain)

  // 每次加密使用随机 IV，密文不同
  const encrypted2 = core.encryptCookie(plain)
  assert.notEqual(encrypted, encrypted2)
})

test('Cookie 加密校验密钥与防篡改', () => {
  process.env.COOKIE_ENCRYPTION_KEY = 'a'.repeat(64)
  const encrypted = core.encryptCookie('secret')
  // 篡改数据部分应解密失败
  const parts = encrypted.split(':')
  const tampered = [parts[0], parts[1], parts[2].slice(0, -2) + '00'].join(':')
  assert.throws(() => core.decryptCookie(tampered))
  assert.throws(() => core.decryptCookie('not-a-valid-format'))
  // 密钥错误
  process.env.COOKIE_ENCRYPTION_KEY = 'b'.repeat(64)
  assert.throws(() => core.decryptCookie(encrypted))
  // 密钥长度非法
  process.env.COOKIE_ENCRYPTION_KEY = '00'
  assert.throws(() => core.encryptCookie('x'), /32 字节/)
  delete process.env.COOKIE_ENCRYPTION_KEY
})

test('UA 池不少于 10 种且随机取值来自池内', () => {
  assert.ok(core.USER_AGENTS.length >= 10)
  for (let i = 0; i < 50; i += 1) {
    assert.ok(core.USER_AGENTS.includes(core.getRandomUserAgent()))
  }
})

test('风控特征检测', () => {
  assert.equal(core.detectBlocked('HTTP/1.1 403 Forbidden'), true)
  assert.equal(core.detectBlocked('您已触发风控，请稍后重试'), true)
  assert.equal(core.detectBlocked('请输入验证码'), true)
  assert.equal(core.detectBlocked('登录过期，请重新登录'), true)
  assert.equal(core.detectBlocked('<html><body>正常页面</body></html>'), false)
})

test('parseFetchResponse 支持 JSON 数组/包装/空数组', () => {
  const list = core.parseFetchResponse('[{"pickupCode":"12-1","mailNo":"SF1"}]')
  assert.equal(list.length, 1)
  assert.equal(list[0].pickupCode, '12-1')

  const wrapped = core.parseFetchResponse('{"success":true,"data":{"packageList":[{"pickupCode":"A","mailNo":"M"}]}}')
  assert.equal(wrapped.length, 1)
  assert.equal(wrapped[0].mailNo, 'M')

  assert.deepEqual(core.parseFetchResponse('{"success":true,"data":[]}'), [])
  assert.deepEqual(core.parseFetchResponse(''), [])
})

test('parseFetchResponse 抛出 JSON 业务错误', () => {
  assert.throws(
    () => core.parseFetchResponse('{"success":false,"message":"请先登录"}'),
    /请先登录/
  )
})

test('parseFetchResponse 支持 HTML data-* 与内嵌 JSON', () => {
  const html = [
    '<tr data-pickup-code="12-100" data-mail-no="SF123456" data-company="顺丰速运" data-shelf="12-2" data-name="张三"></tr>',
    '<tr data-pickup-code="13-200" data-mailno="YT654321"></tr>',
  ].join('')
  const parsed = core.parseFetchResponse(html)
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0].pickupCode, '12-100')
  assert.equal(parsed[0].expressCompany, '顺丰速运')
  assert.equal(parsed[0].lockerLocation, '12-2')
  assert.equal(parsed[0].recipientName, '张三')
  assert.equal(parsed[1].mailNo, 'YT654321')

  const embedded = 'window.__DATA__ = [{"pickupCode":"E-1","mailNo":"EM1"}]</script>'
  const embeddedParsed = core.parseFetchResponse(embedded)
  assert.equal(embeddedParsed.length, 1)
  assert.equal(embeddedParsed[0].mailNo, 'EM1')
})

test('normalizePackage 字段归一化', () => {
  const now = new Date('2026-08-06T00:00:00Z')
  const normalized = core.normalizePackage(
    { pickup_code: '12-100', waybill_no: 'SF1234567890', logisticsCompany: '顺丰速运', shelf_no: '12-2', mobile: '13800138000', recipient_name: '张三' },
    { phoneSuffix: '8000', stationId: 'S1', credId: 'C1', cacheDays: 7, now }
  )
  assert.equal(normalized.pickupCode, '12-100')
  assert.equal(normalized.mailNo, 'SF1234567890')
  assert.equal(normalized.mailNoSuffix, '7890')
  assert.equal(normalized.expressCompany, '顺丰速运')
  assert.equal(normalized.lockerLocation, '12-2')
  assert.equal(normalized.phone, '13800138000')
  assert.equal(normalized.phoneSuffix, '8000')
  assert.equal(normalized.status, 'pending')
  assert.equal(normalized.source, 'fetch')
  assert.equal(normalized.fetchStationId, 'S1')
  assert.equal(normalized.fetchCredentialId, 'C1')
  assert.equal(normalized.fetchExpireAt.getTime(), now.getTime() + 7 * 24 * 3600 * 1000)
  // 默认快递公司
  const fallback = core.normalizePackage({ pickupCode: 'X' }, { phoneSuffix: '0000', stationId: 'S1', credId: 'C1' })
  assert.equal(fallback.expressCompany, '快递包裹')
  assert.equal(fallback.mailNoSuffix, '')
})

test('resolveFetchUrl 优先级：驿站配置 > 环境变量 > 默认值', () => {
  const prev = process.env.FETCH_STATION_URL
  try {
    process.env.FETCH_STATION_URL = 'https://env.example.com/billSearch.htm'
    assert.equal(core.resolveFetchUrl({}), 'https://env.example.com/billSearch.htm')
    assert.equal(core.resolveFetchUrl({ fetchUrl: 'https://station.example.com/x' }), 'https://station.example.com/x')
    assert.equal(core.resolveFetchUrl({ billSearchUrl: 'https://station2.example.com/y' }), 'https://station2.example.com/y')
  } finally {
    if (prev === undefined) delete process.env.FETCH_STATION_URL
    else process.env.FETCH_STATION_URL = prev
  }
  assert.equal(core.resolveFetchUrl({}), core.DEFAULT_STATION_URL)
})

test('buildFetchBody 支持参数映射与附加参数', () => {
  const body = core.buildFetchBody('1234', { stationId: 'S1', csrfToken: 't' }, {
    fetchExtraParams: { stationType: 'cainiao' },
    fetchParamMap: { phoneSuffix: 'mobileSuffix' },
  })
  assert.equal(body.mobileSuffix, '1234')
  assert.equal(body.stationId, 'S1')
  assert.equal(body.csrfToken, 't')
  assert.equal(body.stationType, 'cainiao')
  assert.equal(body.phoneSuffix, undefined)
})

test('CookieManager.acquire 查询条件与排序', async () => {
  const creds = [
    { _id: 'C1', stationId: 'S1', isValid: true, status: 'active', cookieExpireAt: new Date(Date.now() + 3600000), consecutiveFails: 0, weight: 10 },
  ]
  const { db, state } = createFakeDb({ credentials: creds })
  const mgr = new core.CookieManager(db, 'S1')
  const acquired = await mgr.acquire()
  assert.equal(acquired._id, 'C1')

  const where = state.whereCalls[0].cond
  assert.equal(where.stationId, 'S1')
  assert.equal(where.isValid, true)
  assert.equal(where.status, 'active')
  assert.ok(where.cookieExpireAt && '__gt' in where.cookieExpireAt)
  assert.ok(where.consecutiveFails && '__lt' in where.consecutiveFails)
  assert.equal(where.consecutiveFails.__lt, 3)
  assert.deepEqual(state.orderByCalls[0], { collection: 'station_credentials', field: 'weight', dir: 'desc' })
  assert.deepEqual(state.orderByCalls[1], { collection: 'station_credentials', field: 'lastVerifyAt', dir: 'asc' })
  assert.equal(state.limitCalls[0].n, 1)

  // 无可用凭证时抛出
  const empty = createFakeDb({ credentials: [] })
  await assert.rejects(() => new core.CookieManager(empty.db, 'S1').acquire(), /无可用凭证/)
})

test('CookieManager.reportUsage 成功/失败/冷却', async () => {
  const creds = [
    { _id: 'C1', stationId: 'S1', todayRequests: 1, totalRequests: 1, consecutiveFails: 0, status: 'active' },
  ]
  const { db, state } = createFakeDb({ credentials: creds })
  const mgr = new core.CookieManager(db, 'S1')

  await mgr.reportUsage('C1', true)
  assert.equal(creds[0].todayRequests, 2)
  assert.equal(creds[0].totalRequests, 2)
  assert.equal(creds[0].consecutiveFails, 0)
  assert.equal(creds[0].isValid, true)

  // 失败 1 次：仍 active
  await mgr.reportUsage('C1', false, '超时')
  assert.equal(creds[0].consecutiveFails, 1)
  assert.equal(creds[0].status, 'active')
  assert.equal(creds[0].lastFailReason, '超时')

  // 失败累计到 3 次：进入冷却
  await mgr.reportUsage('C1', false, '风控')
  await mgr.reportUsage('C1', false, '风控')
  assert.equal(creds[0].consecutiveFails, 3)
  assert.equal(creds[0].status, 'cooldown')
  assert.equal(creds[0].isValid, false)

  const failUpdate = state.updateCalls.find((c) => c.data && c.data.status === 'cooldown')
  assert.ok(failUpdate)
})

test('getStationFetchConfig 读取驿站配置', async () => {
  const { db } = createFakeDb({
    credentials: [
      { _id: 'S1', stationId: 'S1', fetchUrl: 'https://s.example.com/bill', fetchMock: true, fetchExtraParams: { a: '1' } },
    ],
  })
  const config = await core.getStationFetchConfig(db, 'S1')
  assert.equal(config.fetchUrl, 'https://s.example.com/bill')
  assert.equal(config.fetchMock, true)
  assert.deepEqual(config.fetchExtraParams, { a: '1' })
  // 无配置/读取失败返回 null
  const empty = createFakeDb({ credentials: [] })
  assert.equal(await core.getStationFetchConfig(empty.db, 'NOPE'), null)
})
