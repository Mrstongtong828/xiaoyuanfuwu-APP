const HISTORY_STORAGE_KEY = 'pickupQueryHistory'
const HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
const HISTORY_LIMIT = 20

function maskMailNo(mailNo) {
  const value = String(mailNo || '').trim()
  if (!value) return ''
  if (value.length <= 8) return value
  return value.slice(0, 4) + '****' + value.slice(-4)
}

// 支持两种查询方式：
//   suffix: 手机号尾号后4位（可能对应多件包裹，结果页会展示脱敏收件人姓名）
//   mailNo: 运单号（全局唯一，不会重号）
function normalizeRecord(record) {
  const timestamp = Number(record && record.timestamp)
  const resultCount = Number(record && record.resultCount)
  if (!Number.isFinite(timestamp)) return null
  if (Date.now() - timestamp > HISTORY_RETENTION_MS) return null

  const phoneSuffix = String((record && record.phoneSuffix) || '')
  const mailNo = String((record && record.mailNo) || '').trim().toUpperCase()
  const queryType = /^\d{4}$/.test(phoneSuffix) ? 'suffix' : (mailNo ? 'mailNo' : '')
  if (!queryType) return null

  const queryKey = queryType === 'suffix' ? phoneSuffix : mailNo
  return {
    id: String((record && record.id) || `${timestamp}_${queryType}_${queryKey}`),
    queryType,
    queryKey,
    phoneSuffix: queryType === 'suffix' ? phoneSuffix : '',
    mailNo: queryType === 'mailNo' ? mailNo : '',
    maskedKey: queryType === 'suffix'
      ? `运单号尾号 ${phoneSuffix}`
      : `运单号 ${maskMailNo(mailNo)}`,
    queryTime: String((record && record.queryTime) || ''),
    resultCount: Number.isFinite(resultCount) ? Math.max(0, Math.floor(resultCount)) : 0,
    timestamp
  }
}

function readHistory() {
  let stored = []
  try {
    stored = wx.getStorageSync(HISTORY_STORAGE_KEY) || []
  } catch (error) {
    console.warn('读取查询记录失败', error)
  }
  const records = (Array.isArray(stored) ? stored : [])
    .map(normalizeRecord)
    .filter(Boolean)
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, HISTORY_LIMIT)
  wx.setStorageSync(HISTORY_STORAGE_KEY, records)
  return records
}

function addHistory(record) {
  const normalized = normalizeRecord(record)
  if (!normalized) return readHistory()
  const records = readHistory().filter(
    (item) => item.queryType !== normalized.queryType || item.queryKey !== normalized.queryKey
  )
  records.unshift(normalized)
  const next = records.slice(0, HISTORY_LIMIT)
  wx.setStorageSync(HISTORY_STORAGE_KEY, next)
  return next
}

function removeHistory(id) {
  const next = readHistory().filter((item) => item.id !== id)
  wx.setStorageSync(HISTORY_STORAGE_KEY, next)
  return next
}

function clearHistory() {
  wx.removeStorageSync(HISTORY_STORAGE_KEY)
}

module.exports = {
  HISTORY_STORAGE_KEY,
  readHistory,
  addHistory,
  removeHistory,
  clearHistory
}
