// cloudfunctions/pickup/cainiao.js
// 菜鸟驿站开放平台对接模块
// ---------------------------------------------------------------
// 目标接口：taobao.cainiao.station.package.query（按手机号后 4 位 / 运单号查询取件码）
// 对接模式：淘宝开放平台 TOP 网关（gw.api.taobao.com）三方授权 ISV 模式
//
// 配置来源（优先级：环境变量 > cainiao_config 集合 main 文档）：
//   CAINIAO_APP_KEY       菜鸟开放平台应用 AppKey
//   CAINIAO_APP_SECRET    应用 AppSecret（严禁下发到客户端）
//   CAINIAO_SESSION       驿站主账号授权后生成的 Token（有效期约 1 年，过期需重新授权）
//   CAINIAO_STATION_ID    驿站 ID（数字）
//   CAINIAO_ENABLED       是否启用，默认 'true'
//   CAINIAO_CACHE_TTL_MS  本地缓存有效期，默认 5 分钟
//
// 注意：接口业务参数与返回结构以你在开放平台申请通过后看到的官方文档为准，
//       本模块对请求/响应做了容错处理，字段命名不匹配时可集中在本文件调整。

const https = require('https')
const crypto = require('crypto')

const TOP_GATEWAY = 'https://gw.api.taobao.com/router/rest'
const QUERY_METHOD = 'taobao.cainiao.station.package.query'
const CONFIG_COLLECTION = 'cainiao_config'
const PICKUP_COLLECTION = 'pickup'
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000

// ---------- 基础工具 ----------

function pad2(value) {
  return String(value).padStart(2, '0')
}

// 强制按东八区生成 TOP 时间戳，避免云函数运行在 UTC 时因时差被网关拒绝
function formatTopTimestamp(date = new Date()) {
  const shifted = new Date(date.getTime() + 8 * 3600 * 1000)
  return (
    `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())} ` +
    `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`
  )
}

function md5Sign(params, secret) {
  const sorted = Object.keys(params)
    .sort()
    .map((key) => `${key}${params[key]}`)
    .join('')
  return crypto.createHash('md5').update(secret + sorted + secret, 'utf8').digest('hex').toUpperCase()
}

function httpPostForm(url, body) {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const payload = new URLSearchParams(body).toString()
    const req = https.request(
      {
        hostname: target.hostname,
        port: target.port || 443,
        path: target.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          try {
            resolve(JSON.parse(text))
          } catch (err) {
            resolve({ __raw__: text })
          }
        })
      }
    )
    req.setTimeout(15000, () => req.destroy(new Error('菜鸟接口请求超时')))
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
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

function normalizePresaleDownstream(value) {
  const text = String(value ?? '').trim().toLowerCase().replace(/\s/g, '')
  if (['是', '有', '已下沉', '下沉', 'true', 'yes', 'y', '1'].includes(text)) return true
  if (['否', '无', '未下沉', '非下沉', 'false', 'no', 'n', '0'].includes(text)) return false
  return null
}

// ---------- 配置 ----------

function maskSecret(value) {
  const text = String(value || '')
  if (!text) return ''
  if (text.length <= 4) return '****'
  return `${text.slice(0, 2)}****${text.slice(-4)}`
}

function getCacheTtlMs() {
  const raw = Number(process.env.CAINIAO_CACHE_TTL_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_CACHE_TTL_MS
}

async function readDbConfig(db) {
  try {
    const res = await db.collection(CONFIG_COLLECTION).doc('main').get()
    return res.data || null
  } catch (err) {
    return null
  }
}

async function getConfig(db) {
  const env = {
    appKey: String(process.env.CAINIAO_APP_KEY || '').trim(),
    appSecret: String(process.env.CAINIAO_APP_SECRET || '').trim(),
    session: String(process.env.CAINIAO_SESSION || '').trim(),
    stationId: String(process.env.CAINIAO_STATION_ID || '').trim(),
    enabled: process.env.CAINIAO_ENABLED !== 'false',
    source: 'env',
  }
  if (env.appKey && env.appSecret && env.session && env.stationId && env.enabled) {
    return env
  }
  const stored = await readDbConfig(db)
  if (stored && stored.appKey && stored.appSecret && stored.session && stored.stationId && stored.enabled !== false) {
    return {
      appKey: String(stored.appKey).trim(),
      appSecret: String(stored.appSecret).trim(),
      session: String(stored.session).trim(),
      stationId: String(stored.stationId).trim(),
      enabled: true,
      source: 'db',
    }
  }
  return { enabled: false, source: 'none' }
}

async function saveConfig(db, payload, callerId) {
  await db.collection(CONFIG_COLLECTION).doc('main').set({
    data: {
      appKey: String(payload.appKey || '').trim(),
      appSecret: String(payload.appSecret || '').trim(),
      session: String(payload.session || '').trim(),
      stationId: String(payload.stationId || '').trim(),
      enabled: payload.enabled !== false,
      updatedBy: callerId,
      updateTime: db.serverDate(),
    },
  })
}

// ---------- TOP 调用 ----------

async function callTopApi(cfg, method, bizParams = {}) {
  const params = {
    method,
    app_key: cfg.appKey,
    session: cfg.session,
    timestamp: formatTopTimestamp(),
    format: 'json',
    v: '2.0',
    sign_method: 'md5',
    ...bizParams,
  }
  params.sign = md5Sign(params, cfg.appSecret)
  return httpPostForm(TOP_GATEWAY, params)
}

// 提取 TOP/菜鸟接口的错误信息（没有错误时返回 null）
function extractError(response) {
  if (response && response.error_response) {
    const error = response.error_response
    return {
      code: error.code,
      msg: error.msg || '',
      subCode: error.sub_code || '',
      subMsg: error.sub_msg || '',
    }
  }
  const result = deepFind(response, ['result', 'handle_result'])
  if (result && typeof result === 'object') {
    const success = deepFind(result, ['success'])
    if (success === false || success === 'false') {
      const code = deepFind(result, ['errorCode', 'error_code', 'error_type'])
      const message = deepFind(result, ['errorMsg', 'error_msg', 'msg'])
      return { code, msg: message, subCode: code, subMsg: message }
    }
  }
  return null
}

// 提取包裹数组（容错多种返回结构）
function extractPackageList(response) {
  const candidates = [
    'packageList', 'package_list', 'packages', 'list', 'dataList',
    'data', 'records', 'resultList', 'items', 'packageQueryList', 'queryResultList',
  ]
  const found = deepFind(response, candidates)
  return Array.isArray(found) ? found : []
}

// 归一化单条包裹记录
function normalizePackage(item, fallbackSuffix) {
  const mailNo = pickField(item, ['mailNo', 'mail_no', 'waybillNo', 'waybill_no', 'trackNumber', 'logisticsCode', 'mailNumber'])
  const pickupCode = pickField(item, ['pickupCode', 'pickup_code', 'pickCode', 'pick_code', 'authCode', 'auth_code', 'code', 'pickupCodeStr'])
  const recipientName = pickField(item, ['recipientName', 'recipient_name', 'name', 'customerName'])
  const phoneRaw = pickField(item, ['phone', 'mobile', 'receiverPhone', 'receiver_phone', 'recipientPhone'])
  const phone = phoneRaw.replace(/\D/g, '')
  const expressCompany = pickField(item, ['expressCompany', 'express_company', 'companyName', 'company_name', 'cpName', 'cp_name', 'logisticsCompany'])
  const recipientAddress = pickField(item, [
    'recipientAddress', 'recipient_address', 'address', 'receiverAddress', 'receiver_address',
    'deliveryAddress', 'delivery_address', 'detailAddress', 'detail_address', 'addr', 'addressDetail',
  ])
  const lockerLocation = pickField(item, ['lockerLocation', 'locker_location', 'shelfNo', 'shelf_no', 'location', 'cabinetNo', 'cabinet_no'])
  const packageStatus = pickField(item, ['packageStatus', 'package_status', 'logisticsStatus', 'logistics_status', 'packageState', 'package_state', 'status'])
  const inboundTime = pickField(item, ['inboundTime', 'inbound_time', 'storageTime', 'storage_time', 'arriveTime', 'arrive_time', 'gmtCreate', 'createTime', 'create_time'])
  const isPresaleDownstream = normalizePresaleDownstream(
    pickField(item, ['isPresaleDownstream', 'is_presale_downstream', 'presaleDownstream', 'presale_downstream'])
  )
  const phoneSuffix = phone.length >= 4 ? phone.slice(-4) : fallbackSuffix || ''
  return {
    mailNo,
    pickupCode,
    recipientName,
    phone,
    phoneSuffix,
    recipientAddress,
    expressCompany,
    lockerLocation,
    packageStatus,
    inboundTime,
    isPresaleDownstream,
  }
}

// ---------- 查询 ----------

async function queryPackages(cfg, { phoneSuffix, mailNo }) {
  const bizParams = { station_id: Number(cfg.stationId) }
  if (mailNo) {
    bizParams.mail_no = String(mailNo)
  } else {
    bizParams.phone_suffix = String(phoneSuffix)
  }
  const response = await callTopApi(cfg, QUERY_METHOD, bizParams)
  const error = extractError(response)
  if (error) {
    const err = new Error(error.subMsg || error.msg || '菜鸟接口调用失败')
    err.code = error.code
    err.subCode = error.subCode
    err.response = response
    throw err
  }
  return extractPackageList(response).map((item) => normalizePackage(item, phoneSuffix))
}

// 按手机尾号/运单号查询：本地缓存优先，未命中/过期则实时查菜鸟并回写本地
async function searchPackages(db, cfg, { phoneSuffix, mailNo }) {
  const where = { status: 'pending' }
  if (phoneSuffix) where.phoneSuffix = phoneSuffix
  if (mailNo) where.mailNo = mailNo

  const readLocal = async () => {
    const res = await db.collection(PICKUP_COLLECTION)
      .where(where)
      .orderBy('createTime', 'desc')
      .limit(20)
      .get()
    return res.data || []
  }

  const local = await readLocal()
  const now = Date.now()
  const freshCainiao = local.filter(
    (item) => item.source === 'cainiao' && item.cainiaoCacheExpireAt && item.cainiaoCacheExpireAt > now
  )
  if (freshCainiao.length > 0) {
    return { list: local, source: 'cache' }
  }

  if (cfg.source === 'none' || !cfg.enabled) {
    return { list: local, source: 'local' }
  }

  try {
    const packages = await queryPackages(cfg, { phoneSuffix, mailNo })
    const expireAt = now + getCacheTtlMs()
    for (const pkg of packages) {
      const docId = pkg.mailNo
        ? `cainiao_${pkg.mailNo}`
        : `cainiao_sfx_${pkg.phoneSuffix || phoneSuffix || 'unknown'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
      await db.collection(PICKUP_COLLECTION).doc(docId).set({
        data: {
          phone: pkg.phone,
          phoneSuffix: pkg.phoneSuffix || phoneSuffix,
          recipientName: pkg.recipientName,
          recipientAddress: pkg.recipientAddress || '',
          pickupCode: pkg.pickupCode,
          mailNo: pkg.mailNo,
          mailNoSuffix: pkg.mailNo ? pkg.mailNo.slice(-4) : '',
          expressCompany: pkg.expressCompany,
          lockerLocation: pkg.lockerLocation,
          packageStatus: pkg.packageStatus,
          inboundTime: pkg.inboundTime,
          isPresaleDownstream: pkg.isPresaleDownstream,
          status: 'pending',
          source: 'cainiao',
          batchId: 'CAINIAO',
          cainiaoCacheExpireAt: expireAt,
          createTime: db.serverDate(),
          updateTime: db.serverDate(),
        },
      })
    }
    const merged = await readLocal()
    return { list: merged, source: packages.length > 0 ? 'cainiao' : 'cainiao-empty' }
  } catch (err) {
    return { list: local, source: 'local', error: err.message }
  }
}

// 测试连接：走一次真实查询，区分鉴权/参数/网络问题
async function testConnection(db, cfg) {
  try {
    const response = await callTopApi(cfg, QUERY_METHOD, {
      station_id: Number(cfg.stationId),
      phone_suffix: '0000',
    })
    const error = extractError(response)
    if (error) {
      const authText = `${error.code || ''} ${error.subCode || ''} ${error.subMsg || ''} ${error.msg || ''}`
      const isAuthError = /session|token|sign|appkey|app_key|permission|auth|授权|签名|token失效|密钥/i.test(authText)
      if (isAuthError) {
        return {
          ok: false,
          stage: 'auth-error',
          code: error.code,
          subCode: error.subCode,
          message: `鉴权失败：${error.subMsg || error.msg || error.subCode || '请检查 AppKey/AppSecret/授权 Token'}`,
        }
      }
      return {
        ok: false,
        stage: 'param-error',
        code: error.code,
        subCode: error.subCode,
        message: `网关已连通，但参数校验未通过：${error.subMsg || error.msg || '请核对驿站 ID / 查询参数（以官方文档为准）'}`,
      }
    }
    const list = extractPackageList(response)
    return {
      ok: true,
      stage: 'connected',
      message: '连接成功：网关鉴权通过，已能正常调用查询接口',
      returnedCount: list.length,
    }
  } catch (err) {
    return { ok: false, stage: 'network-error', message: `网络错误：${err.message}` }
  }
}

// 订阅消息通知（可选）：向配置的管理员 openid 发送清理结果通知
// 需要：CAINIAO_CLEAN_TEMPLATE_ID（模板 ID）+ CAINIAO_CLEAN_NOTIFY_OPENIDS（逗号分隔 openid）
// 注意：模板 data 字段（thing1/number2/time3）需与微信公众平台申请的模板字段一致；
//       一次性订阅模板需要用户提前在小程序内授权，配额用完后需重新订阅。
async function sendCleanNotify(cloud, stats) {
  const templateId = String(process.env.CAINIAO_CLEAN_TEMPLATE_ID || '').trim()
  const openids = String(process.env.CAINIAO_CLEAN_NOTIFY_OPENIDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  if (!templateId || openids.length === 0) {
    return { skipped: true, message: '未配置订阅消息通知（CAINIAO_CLEAN_TEMPLATE_ID / CAINIAO_CLEAN_NOTIFY_OPENIDS）' }
  }

  const results = []
  for (const openid of openids) {
    try {
      await cloud.openapi.subscribeMessage.send({
        touser: openid,
        templateId,
        page: 'pages/pickup/list/list',
        data: {
          thing1: { value: String(stats.title || '取件码缓存清理') },
          number2: { value: String(stats.removedTotal ?? 0) },
          time3: { value: String(stats.time || formatTopTimestamp().slice(0, 16)) }
        }
      })
      results.push({ openid, ok: true })
    } catch (err) {
      console.error('[cainiao] 订阅消息发送失败:', openid, err)
      results.push({ openid, ok: false, message: err.errMsg || err.message || '发送失败' })
    }
  }
  return { skipped: false, results }
}

// 清理过期的菜鸟缓存记录（后台手动清理 / pickupClean 定时函数共用逻辑）
// 规则：
//   1) source='cainiao' 且 cainiaoCacheExpireAt 已过期的待取件记录
//   2) source='cainiao' 且缺失 cainiaoCacheExpireAt 的待取件记录（兜底）
//   3) source='cainiao' 且超过保留天数（CAINIAO_RETENTION_DAYS，默认 7 天）的历史记录
async function cleanExpiredCache(db, options = {}) {
  const now = Date.now()
  const maxRemove = Number(options.maxRemove) > 0 ? Number(options.maxRemove) : 2000
  const retentionDays = Number(process.env.CAINIAO_RETENTION_DAYS) > 0 ? Number(process.env.CAINIAO_RETENTION_DAYS) : 7
  let removedTotal = 0

  const removeBatch = async (where) => {
    const res = await db.collection(PICKUP_COLLECTION).where(where).remove()
    return res.stats.removed || 0
  }

  // 1) 过期缓存
  let left = maxRemove
  while (left > 0) {
    const count = await removeBatch({
      source: 'cainiao',
      status: 'pending',
      cainiaoCacheExpireAt: db.command.lt(now),
    })
    if (count === 0) break
    removedTotal += count
    left -= count
  }

  // 2) 缺失过期时间的菜鸟待取件记录（兜底）
  left = maxRemove
  while (left > 0) {
    const count = await removeBatch({
      source: 'cainiao',
      status: 'pending',
      cainiaoCacheExpireAt: db.command.exists(false),
    })
    if (count === 0) break
    removedTotal += count
    left -= count
  }

  // 3) 超过保留天数的历史记录
  const cutoff = new Date(now - retentionDays * 24 * 3600 * 1000)
  left = maxRemove
  while (left > 0) {
    const count = await removeBatch({
      source: 'cainiao',
      createTime: db.command.lt(cutoff),
    })
    if (count === 0) break
    removedTotal += count
    left -= count
  }

  return { removedTotal, retentionDays }
}

module.exports = {
  getConfig,
  readDbConfig,
  saveConfig,
  searchPackages,
  testConnection,
  queryPackages,
  cleanExpiredCache,
  sendCleanNotify,
  maskSecret,
  getCacheTtlMs,
  QUERY_METHOD,
  CONFIG_COLLECTION,
}



