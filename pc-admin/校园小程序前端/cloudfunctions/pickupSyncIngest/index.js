const http = require('http')
const cloud = require('wx-server-sdk')
const {
  DEVICE_ID_PATTERN,
  REQUEST_ID_PATTERN,
  deriveDeviceSecret,
  requestDocumentId,
  sha256,
  signRequest,
  timingSafeEqualText,
} = require('./signature.cjs')
const { deduplicateRecords, isDuplicateKeyError, partitionExistingWaybills } = require('./ingest-core.cjs')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

const PICKUP_COLLECTION = 'pickup'
const DEVICE_COLLECTION = 'pickup_sync_devices'
const REQUEST_COLLECTION = 'pickup_sync_requests'
const MAX_BODY_BYTES = 1024 * 1024
const MAX_RECORDS = 500
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000
const REQUEST_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Device, X-Sync-Timestamp, X-Sync-Request-Id, X-Sync-Signature',
  'Access-Control-Max-Age': '86400',
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    let exceeded = false
    const chunks = []
    req.on('data', (chunk) => {
      if (exceeded) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        exceeded = true
        chunks.length = 0
        reject(new HttpError(413, '请求体超过限制'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!exceeded) resolve(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', reject)
  })
}

function getMasterKey() {
  const value = String(process.env.PICKUP_SYNC_MASTER_KEY || '')
  if (value.length < 32) throw new HttpError(503, '同步服务未完成安全配置')
  return value
}

function normalizePresaleDownstream(value) {
  if (value === true || value === false) return value
  if (value === 1) return true
  if (value === 0) return false
  const text = String(value ?? '').trim().toLowerCase().replace(/\s/g, '')
  if (['是', '有', '已下沉', '下沉', 'true', 'yes', 'y', '1'].includes(text)) return true
  if (['否', '无', '未下沉', '非下沉', 'false', 'no', 'n', '0'].includes(text)) return false
  return null
}

function normalizeRecord(record) {
  return {
    phone: String(record?.phone || '').trim().replace(/\.0$/, '').replace(/\D/g, ''),
    recipientName: String(record?.recipientName || record?.name || '').trim().slice(0, 100),
    pickupCode: String(record?.pickupCode || record?.code || '').trim().slice(0, 100),
    mailNo: String(record?.mailNo || record?.waybillNo || '').trim().toUpperCase().slice(0, 40),
    shelfNo: String(record?.shelfNo || '').trim().slice(0, 100),
    expressCompany: String(record?.expressCompany || record?.company || '').trim().slice(0, 100),
    packageStatus: String(record?.packageStatus || '').trim().slice(0, 100),
    inboundTime: String(record?.inboundTime || '').trim().slice(0, 100),
    isPresaleDownstream: normalizePresaleDownstream(record?.isPresaleDownstream),
    status: record?.status === 'picked' ? 'picked' : 'pending',
    pickupTime: String(record?.pickupTime || '').trim().slice(0, 100),
  }
}

function validateNormalizedRecord(record, index) {
  const hasPhone = /^\d{7,15}$/.test(record.phone)
  const hasMailNo = /^[A-Z0-9-]{6,40}$/.test(record.mailNo)
  if (!record.pickupCode || (!hasPhone && !hasMailNo)) {
    throw new HttpError(400, `第 ${index + 1} 条记录无效，请检查运单号/手机号和取件码`)
  }
}

function cleanIdentifier(value, prefix, maxLength = 100) {
  const text = String(value || '').trim()
  if (!new RegExp(`^${prefix}[A-Za-z0-9_-]{6,${maxLength}}$`).test(text)) {
    throw new HttpError(400, `${prefix.replace(/_$/, '')} 标识不合法`)
  }
  return text
}

async function getDevice(deviceId) {
  let result
  try {
    result = await db.collection(DEVICE_COLLECTION).doc(deviceId).get()
  } catch {
    throw new HttpError(401, '设备凭证无效')
  }
  if (!result.data || result.data.status !== 'active') throw new HttpError(401, '设备凭证无效')
  return result.data
}

async function authenticate(req, url, rawBody) {
  const deviceId = String(req.headers['x-sync-device'] || '')
  const timestampText = String(req.headers['x-sync-timestamp'] || '')
  const requestId = String(req.headers['x-sync-request-id'] || '')
  const providedSignature = String(req.headers['x-sync-signature'] || '')
  if (!DEVICE_ID_PATTERN.test(deviceId) || !REQUEST_ID_PATTERN.test(requestId) || !/^\d{13}$/.test(timestampText)) {
    throw new HttpError(401, '设备签名无效')
  }
  const timestamp = Number(timestampText)
  if (!Number.isSafeInteger(timestamp) || Math.abs(Date.now() - timestamp) > MAX_CLOCK_SKEW_MS) {
    throw new HttpError(401, '设备签名已过期')
  }

  const device = await getDevice(deviceId)
  const keyVersion = Number(device.keyVersion) || 1
  const deviceSecret = deriveDeviceSecret(getMasterKey(), deviceId, keyVersion)
  if (!timingSafeEqualText(sha256(deviceSecret), device.secretHash)) {
    throw new HttpError(401, '设备签名无效')
  }
  const expectedSignature = signRequest(deviceSecret, {
    method: req.method,
    path: url.pathname,
    deviceId,
    timestamp: timestampText,
    requestId,
    rawBody,
  })
  if (!timingSafeEqualText(expectedSignature, providedSignature)) {
    throw new HttpError(401, '设备签名无效')
  }
  return { deviceId, device, requestId, bodyHash: sha256(rawBody) }
}

async function getReplay(deviceId, requestId, bodyHash) {
  const id = requestDocumentId(deviceId, requestId)
  try {
    const result = await db.collection(REQUEST_COLLECTION).doc(id).get()
    if (!result.data) return { id, cached: null }
    if (result.data.bodyHash !== bodyHash) throw new HttpError(409, '请求标识已被其他内容使用')
    if (result.data.status === 'done' && result.data.response) return { id, cached: result.data.response }
    throw new HttpError(409, '请求正在处理，请稍后重试')
  } catch (error) {
    if (error instanceof HttpError) throw error
    return { id, cached: null }
  }
}

async function markRequest(id, data) {
  await db.collection(REQUEST_COLLECTION).doc(id).set({
    data: {
      ...data,
      updatedAt: db.serverDate(),
      expiresAt: new Date(Date.now() + REQUEST_RETENTION_MS),
    },
  })
}

async function importRecords(payload, auth) {
  const runId = cleanIdentifier(payload.runId, 'run_')
  const batchId = cleanIdentifier(payload.batchId, 'SYNC_')
  const accountId = cleanIdentifier(payload.account?.id, 'acct_')
  const accountName = String(payload.account?.name || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  if (!accountName) throw new HttpError(400, '账号名称不能为空')
  if (!Array.isArray(payload.records) || payload.records.length === 0) throw new HttpError(400, '导入数据不能为空')
  if (payload.records.length > MAX_RECORDS) throw new HttpError(400, `单次最多导入 ${MAX_RECORDS} 条记录`)

  let normalizedRecords = payload.records.map(normalizeRecord)
  normalizedRecords.forEach(validateNormalizedRecord)

  const deduplicated = deduplicateRecords(normalizedRecords)
  normalizedRecords = deduplicated.records
  let skippedCount = deduplicated.skippedCount

  const mailNoRecords = normalizedRecords.filter((record) => record.mailNo)
  let updatedCount = 0
  if (mailNoRecords.length) {
    const existingDocuments = []
    for (let index = 0; index < mailNoRecords.length; index += 100) {
      const mailNumbers = mailNoRecords.slice(index, index + 100).map((record) => record.mailNo)
      const result = await db.collection(PICKUP_COLLECTION)
        .where({ mailNo: _.in(mailNumbers) })
        .field({ _id: true, mailNo: true, phone: true, recipientName: true })
        .limit(100)
        .get()
      existingDocuments.push(...result.data)
    }
    const partitioned = partitionExistingWaybills(normalizedRecords, existingDocuments)
    skippedCount += partitioned.skippedCount
    normalizedRecords = partitioned.newRecords
    for (let index = 0; index < partitioned.updates.length; index += 20) {
      const updates = partitioned.updates.slice(index, index + 20)
      await Promise.all(updates.map((update) => db.collection(PICKUP_COLLECTION).doc(update.id).update({
        data: {
          ...update.data,
          syncDeviceId: auth.deviceId,
          syncRunId: runId,
          updateTime: db.serverDate(),
        },
      })))
      updatedCount += updates.length
    }
  }

  const pickupCodeRecords = normalizedRecords.filter((record) => record.pickupCode)
  if (pickupCodeRecords.length) {
    const existingPickupCodes = new Set()
    for (let index = 0; index < pickupCodeRecords.length; index += 100) {
      const pickupCodes = pickupCodeRecords.slice(index, index + 100).map((record) => record.pickupCode)
      const result = await db.collection(PICKUP_COLLECTION)
        .where({ pickupCode: _.in(pickupCodes) })
        .field({ pickupCode: true })
        .limit(100)
        .get()
      result.data.forEach((doc) => existingPickupCodes.add(doc.pickupCode))
    }
    const unique = normalizedRecords.filter((record) => !record.pickupCode || !existingPickupCodes.has(record.pickupCode))
    skippedCount += normalizedRecords.length - unique.length
    normalizedRecords = unique
  }

  let insertedCount = 0
  for (let index = 0; index < normalizedRecords.length; index += 20) {
    const docs = normalizedRecords.slice(index, index + 20).map((record) => ({
      phone: record.phone,
      phoneSuffix: record.phone ? record.phone.slice(-4) : '',
      recipientName: record.recipientName,
      pickupCode: record.pickupCode,
      mailNo: record.mailNo,
      mailNoSuffix: record.mailNo ? record.mailNo.slice(-4) : '',
      shelfNo: record.shelfNo,
      expressCompany: record.expressCompany,
      packageStatus: record.packageStatus,
      inboundTime: record.inboundTime,
      isPresaleDownstream: record.isPresaleDownstream,
      status: record.status,
      pickupTime: record.pickupTime || null,
      batchId,
      source: 'cainiao_unattended',
      sourceAccountId: accountId,
      sourceAccountName: accountName,
      syncDeviceId: auth.deviceId,
      syncRunId: runId,
      importedBy: `device:${auth.deviceId}`,
      createTime: db.serverDate(),
      updateTime: db.serverDate(),
    }))
    const writes = await Promise.allSettled(docs.map((doc) => db.collection(PICKUP_COLLECTION).add({ data: doc })))
    for (const write of writes) {
      if (write.status === 'fulfilled') {
        insertedCount += 1
      } else if (isDuplicateKeyError(write.reason)) {
        skippedCount += 1
      } else {
        throw write.reason
      }
    }
  }

  return { insertedCount, updatedCount, skippedCount, batchId, runId, accountId, accountName }
}

async function updateDeviceRun(deviceId, run) {
  await db.collection(DEVICE_COLLECTION).doc(deviceId).update({
    data: {
      lastSeenAt: db.serverDate(),
      lastRun: _.set({ ...run, reportedAt: db.serverDate() }),
      updatedAt: db.serverDate(),
    },
  })
}

async function processRequest(req, res, url) {
  const rawBody = await readBody(req)
  let payload
  try {
    payload = JSON.parse(rawBody || '{}')
  } catch {
    throw new HttpError(400, '请求体不是有效 JSON')
  }

  const auth = await authenticate(req, url, rawBody)
  const replay = await getReplay(auth.deviceId, auth.requestId, auth.bodyHash)
  if (replay.cached) {
    sendJson(res, 200, { ...replay.cached, replayed: true })
    return
  }
  await markRequest(replay.id, {
    deviceId: auth.deviceId,
    requestId: auth.requestId,
    bodyHash: auth.bodyHash,
    batchId: String(payload.batchId || ''),
    status: 'processing',
    createdAt: db.serverDate(),
  })

  try {
    let response
    if (payload.kind === 'status') {
      const runId = cleanIdentifier(payload.runId, 'run_')
      const summary = payload.summary && typeof payload.summary === 'object' ? payload.summary : {}
      const safeSummary = {
        runId,
        status: String(summary.status || '').slice(0, 30),
        startedAt: String(summary.startedAt || '').slice(0, 40),
        finishedAt: String(summary.finishedAt || '').slice(0, 40),
        accountCount: Math.max(0, Math.min(8, Number(summary.accountCount) || 0)),
        succeededCount: Math.max(0, Math.min(8, Number(summary.succeededCount) || 0)),
        failedCount: Math.max(0, Math.min(8, Number(summary.failedCount) || 0)),
        insertedCount: Math.max(0, Number(summary.insertedCount) || 0),
        updatedCount: Math.max(0, Number(summary.updatedCount) || 0),
        skippedCount: Math.max(0, Number(summary.skippedCount) || 0),
        message: String(summary.message || '').slice(0, 300),
      }
      await updateDeviceRun(auth.deviceId, safeSummary)
      response = { success: true, data: safeSummary, message: '同步状态已上报' }
    } else {
      const result = await importRecords(payload, auth)
      await updateDeviceRun(auth.deviceId, {
        runId: result.runId,
        status: 'running',
        accountId: result.accountId,
        accountName: result.accountName,
        insertedCount: result.insertedCount,
        updatedCount: result.updatedCount,
        skippedCount: result.skippedCount,
      })
      response = { success: true, data: result, message: '无人值守同步导入完成' }
    }
    await markRequest(replay.id, {
      deviceId: auth.deviceId,
      requestId: auth.requestId,
      bodyHash: auth.bodyHash,
      batchId: String(payload.batchId || ''),
      status: 'done',
      response,
      createdAt: db.serverDate(),
    })
    sendJson(res, 200, response)
  } catch (error) {
    await markRequest(replay.id, {
      deviceId: auth.deviceId,
      requestId: auth.requestId,
      bodyHash: auth.bodyHash,
      batchId: String(payload.batchId || ''),
      status: 'error',
      error: String(error.message || '处理失败').slice(0, 300),
      createdAt: db.serverDate(),
    }).catch(() => {})
    throw error
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS)
    res.end()
    return
  }

  const url = new URL(req.url || '/', 'http://127.0.0.1')
  if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/api/pickup-sync/health')) {
    sendJson(res, 200, { success: true, name: 'pickup-sync-ingest', version: '1.0.0' })
    return
  }

  const allowedPaths = new Set(['/', '/api/pickup-sync', '/api/pickup-sync-status'])
  if (!allowedPaths.has(url.pathname)) {
    sendJson(res, 404, { success: false, message: 'not found' })
    return
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { success: false, message: 'method not allowed' })
    return
  }

  try {
    await processRequest(req, res, url)
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500
    if (status >= 500) console.error('[pickupSyncIngest]', error)
    if (!res.headersSent) sendJson(res, status, { success: false, message: status >= 500 ? '同步服务暂时不可用' : error.message })
  }
})

server.listen(9000)
