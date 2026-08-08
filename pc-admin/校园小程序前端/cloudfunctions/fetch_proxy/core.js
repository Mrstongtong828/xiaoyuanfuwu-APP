// cloudfunctions/fetch_proxy/core.js
// fetch_proxy 核心逻辑（纯逻辑，不依赖 wx-server-sdk 运行环境，可在本地单测）
// index.js 为云函数入口：负责初始化数据库、参数校验与 action 路由，具体逻辑统一走本模块。
// ---------------------------------------------------------------
// 说明：
//   - 本模块实现 P1 阶段所有 TODO（AES-256-GCM、HTTPS 表单请求、UA 轮换、
//     响应解析、结果归一化、CookieManager、抓取日志）。
//   - 第三方驿站接口地址支持三档配置（优先级从高到低）：
//       1. stations 集合文档字段 fetchUrl / billSearchUrl
//       2. 环境变量 FETCH_STATION_URL
//       3. 内置默认值 DEFAULT_STATION_URL（菜鸟驿站工作台 billSearch.htm）
//   - 请求参数名可经 stations.fetchParamMap 映射；额外固定参数可经 fetchExtraParams 注入。
//   - FETCH_MOCK=1（或驿站文档 fetchMock=true）时返回模拟数据，便于端到端联调。
// ---------------------------------------------------------------

const crypto = require('crypto')
const http = require('http')
const https = require('https')

const COLLECTION_CREDENTIALS = 'station_credentials'
const COLLECTION_STATIONS = 'stations'
const COLLECTION_FETCH_LOGS = 'fetch_logs'

const DEFAULT_TIMEOUT_MS = 10000
const DEFAULT_CACHE_DAYS = 7
const FAIL_COOLDOWN_THRESHOLD = 3
const DEFAULT_STATION_URL = 'https://cainiaoyizhan.cainiao.com/poststation/billSearch.htm'
const DEFAULT_TEST_PHONE_SUFFIX = '0000'

// 10+ 种常见机型/浏览器 UA，请求时随机轮换，降低被风控识别的概率
const USER_AGENTS = [
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (iPad; CPU OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 13; SM-S9110) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 13; 23046PNC9C) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 13; HUAWEI P60 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 12; M2012K11AC) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 12; Redmi K40) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15',
]

// ========== 基础工具 ==========

function pad2(value) {
  return String(value).padStart(2, '0')
}

function getEncryptionKey() {
  const raw = String(process.env.COOKIE_ENCRYPTION_KEY || '').trim()
  if (!raw) throw new Error('未配置 COOKIE_ENCRYPTION_KEY 环境变量')
  const key = Buffer.from(raw, 'hex')
  if (key.length !== 32) throw new Error('COOKIE_ENCRYPTION_KEY 必须是 32 字节（64 位 hex 字符串）')
  return key
}

// AES-256-GCM 加密 Cookie，输出格式：ivHex:authTagHex:dataHex
function encryptCookie(plaintext) {
  const key = getEncryptionKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return [iv.toString('hex'), authTag.toString('hex'), encrypted.toString('hex')].join(':')
}

function decryptCookie(ciphertext) {
  const key = getEncryptionKey()
  const parts = String(ciphertext || '').split(':')
  if (parts.length !== 3) throw new Error('Cookie 密文格式无效')
  const [ivHex, authTagHex, dataHex] = parts
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'))
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()])
  return decrypted.toString('utf8')
}

// 在任意嵌套对象中按 key 数组查找第一个命中的值（容错解析用）
function deepFind(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined
  for (const key of keys) {
    if (key in obj) return obj[key]
  }
  for (const value of Object.values(obj)) {
    if (value && typeof value === 'object') {
      const found = deepFind(value, keys)
      if (found !== undefined) return found
    }
  }
  return undefined
}

function pickField(obj, keys) {
  const value = deepFind(obj, keys)
  if (value === undefined || value === null) return ''
  return String(value).trim()
}

// 请求特征随机化：随机 UA
function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)]
}

// 请求特征随机化：随机延迟（防风控）。用户抓取默认 500-1500ms，验证请求可传更短区间。
function addRandomDelay(minMs = 500, maxMs = 1500) {
  const min = Math.max(0, Number(minMs) || 0)
  const max = Math.max(min, Number(maxMs) || 0)
  const delay = min + Math.random() * (max - min)
  return new Promise((resolve) => setTimeout(resolve, delay))
}

// 风控/登录失效特征检测
const BLOCK_PATTERNS = [
  /403/, /302/, /401/,
  /forbidden/i,
  /风控/i,
  /验证码/i,
  /登录过期/i,
  /请登录/i,
  /重新登录/i,
  /login\.html/i,
  /系统繁忙/i,
]

function detectBlocked(text) {
  const content = typeof text === 'string' ? text : JSON.stringify(text || '')
  return BLOCK_PATTERNS.some((pattern) => pattern.test(content))
}

// ---------- HTTPS 表单 POST ----------
// 参考 pickup/cainiao.js 的 httpPostForm，扩展：自定义 headers、超时、状态码/响应头返回。
function httpPostForm(url, body = {}, headers = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    let target
    try {
      target = new URL(url)
    } catch (err) {
      return reject(new Error(`URL 无效: ${url}`))
    }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      return reject(new Error(`不支持的协议: ${target.protocol}`))
    }
    const payload = new URLSearchParams(body).toString()
    const requestHeaders = {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'Content-Length': Buffer.byteLength(payload),
      'User-Agent': headers['User-Agent'] || headers['user-agent'] || getRandomUserAgent(),
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      Connection: 'close',
      ...headers,
    }
    const transport = target.protocol === 'https:' ? https : http
    const req = transport.request(
      {
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: target.pathname + target.search,
        method: 'POST',
        headers: requestHeaders,
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve({ statusCode: res.statusCode, headers: res.headers, text })
        })
      }
    )
    req.setTimeout(Number(timeoutMs) || DEFAULT_TIMEOUT_MS, () => req.destroy(new Error('请求超时')))
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

// ========== 响应解析 ==========

function extractPackageList(parsed) {
  if (Array.isArray(parsed)) return parsed
  const candidates = [
    'packageList', 'package_list', 'packages', 'list', 'dataList',
    'data', 'records', 'resultList', 'items', 'packageQueryList',
    'queryResultList', 'rows',
  ]
  const found = deepFind(parsed, candidates)
  if (Array.isArray(found)) return found
  // 命中的是对象（如 data: { packageList: [...] }）时，在其内部继续找数组
  if (found && typeof found === 'object') {
    const nested = deepFind(found, candidates)
    if (Array.isArray(nested)) return nested
  }
  return []
}

// JSON 业务错误（success=false / errorMsg 等）时抛出，避免把失败误判为"无包裹"
function throwIfJsonError(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
  const success = parsed.success
  if (success === false || success === 'false' || success === 0) {
    const message = parsed.message || parsed.msg || parsed.errorMsg || '查询失败（接口返回失败）'
    throw new Error(String(message))
  }
}

// 扫描从 startIndex 开始的平衡 JSON 片段并尝试解析
function scanJson(text, startIndex) {
  const stack = []
  let inString = false
  let escape = false
  for (let i = startIndex; i < text.length; i += 1) {
    const ch = text[i]
    if (inString) {
      if (escape) { escape = false; continue }
      if (ch === '\\') { escape = true; continue }
      if (ch === '"') inString = false
      continue
    }
    if (ch === '"') { inString = true; continue }
    if (ch === '{' || ch === '[') {
      stack.push(ch)
      continue
    }
    if (ch === '}' || ch === ']') {
      if (stack.length === 0) return null
      const open = stack.pop()
      if ((open === '{' && ch !== '}') || (open === '[' && ch !== ']')) return null
      if (stack.length === 0) {
        try {
          return JSON.parse(text.slice(startIndex, i + 1))
        } catch (err) {
          return null
        }
      }
    }
  }
  return null
}

// 提取 HTML/文本中内嵌的 JSON 数组（如 window.__DATA__ = [...]）
function extractEmbeddedJsonList(text) {
  const results = []
  const regex = /\[\s*\{/g
  let match
  while ((match = regex.exec(text)) !== null) {
    const parsed = scanJson(text, match.index)
    if (parsed && Array.isArray(parsed)) results.push(parsed)
  }
  return results
}

// 提取 HTML 中 data-* 属性的包裹行（取件码、运单号、公司、柜位等）
function extractHtmlPackages(html) {
  const packages = []
  const pickupRegex = /data-(?:pickup[-_]?code|code)="([^"]*)"/gi
  const mailNoRegex = /data-(?:mail[-_]?no|mailno|waybill|waybill[-_]?no)="([^"]*)"/gi
  const companyRegex = /data-(?:company|express|express[-_]?company|logistics[-_]?company)="([^"]*)"/gi
  const shelfRegex = /data-(?:shelf|shelf[-_]?no|locker|location|cabinet)="([^"]*)"/gi
  const nameRegex = /data-(?:name|recipient|recipient[-_]?name)="([^"]*)"/gi
  const pickupMatches = Array.from(html.matchAll(pickupRegex))
  const mailNoMatches = Array.from(html.matchAll(mailNoRegex))
  const companyMatches = Array.from(html.matchAll(companyRegex))
  const shelfMatches = Array.from(html.matchAll(shelfRegex))
  const nameMatches = Array.from(html.matchAll(nameRegex))
  const count = Math.max(pickupMatches.length, mailNoMatches.length)
  for (let i = 0; i < count; i += 1) {
    const item = {
      pickupCode: pickupMatches[i] ? pickupMatches[i][1] : '',
      mailNo: mailNoMatches[i] ? mailNoMatches[i][1] : '',
      expressCompany: companyMatches[i] ? companyMatches[i][1] : '',
      lockerLocation: shelfMatches[i] ? shelfMatches[i][1] : '',
      recipientName: nameMatches[i] ? nameMatches[i][1] : '',
    }
    if (item.pickupCode || item.mailNo) packages.push(item)
  }
  return packages
}

// 解析抓取响应，返回原始包裹数组（没有包裹时返回空数组）
function parseFetchResponse(text) {
  const content = typeof text === 'string' ? text : String(text || '')
  if (!content.trim()) return []

  // 1) 直接 JSON（顶层数组本身就是包裹列表）
  try {
    const parsed = JSON.parse(content)
    throwIfJsonError(parsed)
    if (Array.isArray(parsed)) return parsed
    const list = extractPackageList(parsed)
    return Array.isArray(list) ? list : []
  } catch (err) {
    if (err instanceof SyntaxError) {
      // 不是纯 JSON，继续走 HTML/内嵌 JSON 分支
    } else {
      throw err // 业务错误（success=false 等）
    }
  }

  // 2) HTML/文本中内嵌 JSON
  for (const embedded of extractEmbeddedJsonList(content)) {
    if (embedded.length > 0) return embedded
  }

  // 3) HTML data-* 属性
  const htmlPackages = extractHtmlPackages(content)
  if (htmlPackages.length > 0) return htmlPackages

  return []
}

// ========== 抓取请求构造 ==========

function resolveFetchUrl(stationConfig) {
  const fromStation = stationConfig && (stationConfig.fetchUrl || stationConfig.billSearchUrl)
  const fromEnv = String(process.env.FETCH_STATION_URL || '').trim()
  return fromStation || fromEnv || DEFAULT_STATION_URL
}

// 构造第三方接口请求体（支持参数名映射与固定附加参数）
function buildFetchBody(phoneSuffix, cred, stationConfig) {
  const body = { phoneSuffix }
  if (cred && cred.stationId) body.stationId = cred.stationId
  if (cred && cred.csrfToken) body.csrfToken = cred.csrfToken

  const extra = (stationConfig && stationConfig.fetchExtraParams) || {}
  if (extra && typeof extra === 'object') {
    for (const [key, value] of Object.entries(extra)) body[key] = value
  }

  const paramMap = (stationConfig && stationConfig.fetchParamMap) || {}
  if (paramMap && typeof paramMap === 'object') {
    const mapped = {}
    for (const [key, value] of Object.entries(body)) {
      mapped[paramMap[key] || key] = value
    }
    return mapped
  }
  return body
}

// 读取驿站抓取配置（stations 集合），读取失败时返回 null（走默认配置）
async function getStationFetchConfig(db, stationId) {
  try {
    const res = await db.collection(COLLECTION_STATIONS).where({ stationId }).limit(1).get()
    const station = res.data && res.data[0]
    if (!station) return null
    return {
      fetchUrl: station.fetchUrl || station.billSearchUrl || '',
      fetchExtraParams: station.fetchExtraParams || null,
      fetchParamMap: station.fetchParamMap || null,
      fetchMock: station.fetchMock === true,
    }
  } catch (err) {
    return null
  }
}

// ========== Cookie 管理器 ==========

class CookieManager {
  constructor(db, stationId) {
    this.db = db
    this.stationId = stationId
  }

  _collection() {
    return this.db.collection(COLLECTION_CREDENTIALS)
  }

  // 从凭证池获取一个可用 Cookie：有效、未过期、未冷却，按权重优先、最近验证时间升序
  async acquire() {
    const res = await this._collection()
      .where({
        stationId: this.stationId,
        isValid: true,
        status: 'active',
        cookieExpireAt: this.db.command.gt(new Date()),
        consecutiveFails: this.db.command.lt(FAIL_COOLDOWN_THRESHOLD),
      })
      .orderBy('weight', 'desc')
      .orderBy('lastVerifyAt', 'asc')
      .limit(1)
      .get()
    if (!res.data || !res.data.length) throw new Error('无可用凭证')
    return res.data[0]
  }

  // 按 ID 取凭证（验证动作使用，可命中连续失败中的凭证）
  async getById(credId) {
    if (!credId) return null
    try {
      const res = await this._collection().doc(credId).get()
      return res.data || null
    } catch (err) {
      return null
    }
  }

  // 上报凭证使用结果：成功清零连续失败；失败累加并达到阈值进入冷却
  async reportUsage(credId, ok, errorMsg = '') {
    const now = new Date()
    if (ok) {
      await this._collection().doc(credId).update({
        data: {
          todayRequests: this.db.command.inc(1),
          totalRequests: this.db.command.inc(1),
          'usageStats.success': this.db.command.inc(1),
          consecutiveFails: 0,
          isValid: true,
          lastUsedAt: now,
          updatedAt: now,
        },
      })
      return
    }

    // 失败：读取当前连续失败次数，显式计算下一次状态（避免 cond 对更新后字段取值不确定）
    let currentFails = 0
    try {
      const res = await this._collection().doc(credId).get()
      currentFails = Number(res.data && res.data.consecutiveFails) || 0
    } catch (err) {
      // 读取失败也继续，按 0 处理
    }
    const nextFails = currentFails + 1
    await this._collection().doc(credId).update({
      data: {
        totalRequests: this.db.command.inc(1),
        'usageStats.fail': this.db.command.inc(1),
        consecutiveFails: nextFails,
        isValid: nextFails < FAIL_COOLDOWN_THRESHOLD,
        status: nextFails >= FAIL_COOLDOWN_THRESHOLD ? 'cooldown' : 'active',
        lastFailAt: now,
        lastFailReason: String(errorMsg || '').slice(0, 500),
        updatedAt: now,
      },
    })
  }
}

// ========== 抓取执行器 ==========

class FetchExecutor {
  constructor(cookieMgr, options = {}) {
    this.cookieMgr = cookieMgr
    this.timeoutMs = Number(options.timeoutMs) || Number(process.env.FETCH_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS
  }

  // 核心抓取：携带凭证 Cookie 模拟 POST 请求，返回归一化前的原始包裹数组
  async fetchPackage(phoneSuffix, cred, stationConfig = {}) {
    const url = resolveFetchUrl(stationConfig)
    const cookie = decryptCookie(cred.cookie)
    const body = buildFetchBody(phoneSuffix, cred, stationConfig)
    const origin = new URL(url).origin
    const response = await httpPostForm(
      url,
      body,
      {
        Cookie: cookie,
        'User-Agent': getRandomUserAgent(),
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${origin}/`,
        Origin: origin,
      },
      this.timeoutMs
    )

    if ([401, 403, 302].includes(response.statusCode)) {
      throw new Error(`请求被拦截（HTTP ${response.statusCode}），凭证可能失效`)
    }
    if (detectBlocked(response.text)) {
      throw new Error('请求被风控拦截，凭证可能失效')
    }
    return this.parseResponse(response.text, phoneSuffix)
  }

  // 解析响应并补齐手机尾号
  parseResponse(text, phoneSuffix) {
    const packages = parseFetchResponse(text)
    return packages.map((item) => ({
      ...item,
      phoneSuffix: item.phoneSuffix || phoneSuffix,
    }))
  }
}

// ========== 结果归一化与写入 ==========

// 归一化单条记录为 pickup 集合结构（与 cainiao 记录字段对齐，来源标记 fetch）
function normalizePackage(item, options) {
  const { phoneSuffix, stationId, credId, cacheDays = DEFAULT_CACHE_DAYS, now = new Date() } = options || {}
  const mailNo = pickField(item, [
    'mailNo', 'mail_no', 'waybillNo', 'waybill_no', 'trackNumber',
    'logisticsCode', 'mailNumber', 'billNo', 'bill_no', 'rawMailNo',
  ])
  const pickupCode = pickField(item, [
    'pickupCode', 'pickup_code', 'pickCode', 'pick_code',
    'authCode', 'auth_code', 'code', 'pickupCodeStr',
  ])
  const recipientName = pickField(item, ['recipientName', 'recipient_name', 'name', 'customerName'])
  const expressCompany = pickField(item, [
    'expressCompany', 'express_company', 'companyName', 'company_name',
    'cpName', 'cp_name', 'logisticsCompany', 'company',
  ])
  const lockerLocation = pickField(item, [
    'lockerLocation', 'locker_location', 'shelfNo', 'shelf_no',
    'location', 'cabinetNo', 'cabinet_no', 'shelf',
  ])
  const packageStatus = pickField(item, [
    'packageStatus', 'package_status', 'logisticsStatus', 'logistics_status',
    'packageState', 'package_state', 'status',
  ])
  const inboundTime = pickField(item, [
    'inboundTime', 'inbound_time', 'storageTime', 'storage_time',
    'arriveTime', 'arrive_time', 'gmtCreate', 'createTime', 'create_time',
  ])
  const phoneRaw = pickField(item, ['phone', 'mobile', 'receiverPhone', 'receiver_phone', 'recipientPhone'])
  const phone = phoneRaw.replace(/\D/g, '')
  const suffix = phone.length >= 4 ? phone.slice(-4) : phoneSuffix
  const expireAt = new Date(now.getTime() + cacheDays * 24 * 3600 * 1000)

  return {
    phone,
    phoneSuffix: suffix,
    recipientName,
    pickupCode,
    mailNo,
    mailNoSuffix: mailNo ? mailNo.slice(-4) : '',
    expressCompany: expressCompany || '快递包裹',
    lockerLocation,
    packageStatus,
    inboundTime,
    status: 'pending',
    source: 'fetch',
    fetchStationId: stationId,
    fetchCredentialId: credId,
    fetchExpireAt: expireAt,
    createTime: now,
    updateTime: now,
  }
}

// 写入抓取审计日志（失败不抛出，避免影响主流程）
async function writeFetchLog(db, entry) {
  try {
    await db.collection(COLLECTION_FETCH_LOGS).add({
      data: {
        stationId: entry.stationId,
        credentialId: entry.credentialId,
        action: entry.action || 'fetch',
        input: entry.input,
        status: entry.status,
        durationMs: entry.durationMs,
        resultCount: entry.resultCount || 0,
        errorMessage: entry.errorMessage || '',
        createdAt: new Date(),
      },
    })
  } catch (err) {
    console.error('[fetch_proxy] 日志写入失败:', err)
  }
}

// ========== 模拟数据（联调用） ==========

// 返回一条模拟包裹（用于 FETCH_MOCK=1 / fetchMock=true 的端到端联调）
function mockFetchPackages(phoneSuffix) {
  const seed = Number(String(phoneSuffix || '0000').slice(-2)) || 1
  const now = new Date()
  const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`
  return [
    {
      pickupCode: `12-${1000 + seed * 37}`,
      mailNo: `7900${String(seed).padStart(4, '0')}${700 + seed * 7}`,
      expressCompany: '中通快递',
      recipientName: `测试用户${seed}`,
      lockerLocation: '12-2',
      packageStatus: `已到站${stamp}`,
      inboundTime: '2026-08-01 10:00:00',
      phoneSuffix,
    },
  ]
}

module.exports = {
  // 常量
  COLLECTION_CREDENTIALS,
  COLLECTION_STATIONS,
  COLLECTION_FETCH_LOGS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_CACHE_DAYS,
  DEFAULT_STATION_URL,
  DEFAULT_TEST_PHONE_SUFFIX,
  FAIL_COOLDOWN_THRESHOLD,
  USER_AGENTS,
  // 工具
  pad2,
  deepFind,
  pickField,
  getEncryptionKey,
  encryptCookie,
  decryptCookie,
  httpPostForm,
  getRandomUserAgent,
  addRandomDelay,
  detectBlocked,
  // 解析
  parseFetchResponse,
  extractPackageList,
  extractHtmlPackages,
  // 请求构造
  resolveFetchUrl,
  buildFetchBody,
  getStationFetchConfig,
  // 类
  CookieManager,
  FetchExecutor,
  // 归一化/日志
  normalizePackage,
  writeFetchLog,
  // 模拟
  mockFetchPackages,
}


