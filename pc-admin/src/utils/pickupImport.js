const FIELD_ALIASES = {
  mailNo: ['运单号', '快递单号', '物流单号', 'mailNo', 'waybillNo'],
  shelfNo: ['货架号', '货架', '库位号', 'shelfNo'],
  phone: ['手机号', '手机', '联系电话', 'phone', 'mobile'],
  recipientName: ['姓名', '收件人', '收件人姓名', 'name', 'recipientName'],
  pickupCode: ['取件码', '取件号', '取件编码', 'code', 'pickupCode'],
  expressCompany: ['物流公司', '快递公司', '承运公司', 'expressCompany', 'logisticsCompany', 'company'],
  packageStatus: ['包裹状态', '物流状态', 'packageStatus', 'logisticsStatus'],
  inboundTime: ['入库时间', '入站时间', '到站时间', 'inboundTime', 'storageTime'],
  isPresaleDownstream: ['是否预售下沉', '预售下沉', 'isPresaleDownstream', 'presaleDownstream'],
}

function normalizeHeader(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_\-（）()：:]/g, '')
}

function formatDate(value) {
  const pad = (number) => String(number).padStart(2, '0')
  return (
    `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ` +
    `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  )
}

export function normalizeText(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return formatDate(value)
  return String(value ?? '').trim()
}

export function normalizePhone(value) {
  return normalizeText(value).replace(/\.0$/, '').replace(/\D/g, '')
}

export function normalizeMailNo(value) {
  return normalizeText(value).replace(/-\d+-\d+-?$/, '').toUpperCase()
}

export function buildPickupCode(shelfNo, mailNo) {
  return `${normalizeText(shelfNo)}${normalizeMailNo(mailNo).slice(-4)}`
}

export function normalizePresaleDownstream(value) {
  if (value === true || value === false) return value
  if (value === 1) return true
  if (value === 0) return false

  const text = normalizeText(value).toLowerCase().replace(/\s/g, '')
  if (['是', '有', '已下沉', '下沉', 'true', 'yes', 'y', '1'].includes(text)) return true
  if (['否', '无', '未下沉', '非下沉', 'false', 'no', 'n', '0'].includes(text)) return false
  return null
}

const PICKED_STATUS_KEYWORDS = ['已签收', '已取走', '已提取', '已取件', '已出库', '签收', '取走']
const PICKED_TIME_PATTERN = /\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}|\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/

// 从包裹状态文本判断是否已取件，如 "已签收2026-08-04 10:30:00" → status=picked + pickupTime
export function detectPickedStatus(packageStatus) {
  const text = normalizeText(packageStatus)
  if (!text) return { status: '', pickupTime: '' }
  const matched = PICKED_STATUS_KEYWORDS.some((keyword) => text.includes(keyword))
  if (!matched) return { status: '', pickupTime: '' }
  const timeMatch = text.match(PICKED_TIME_PATTERN)
  return { status: 'picked', pickupTime: timeMatch ? timeMatch[0].replace('T', ' ') : '' }
}

function findColumn(headers, aliases) {
  const normalizedAliases = new Set(aliases.map(normalizeHeader))
  return headers.findIndex((header) => normalizedAliases.has(normalizeHeader(header)))
}

function findHeaderRow(matrix) {
  const primaryAliases = [
    ...FIELD_ALIASES.mailNo,
    ...FIELD_ALIASES.shelfNo,
    ...FIELD_ALIASES.phone,
    ...FIELD_ALIASES.pickupCode,
  ]
  const normalizedPrimaryAliases = new Set(primaryAliases.map(normalizeHeader))
  return matrix.findIndex((row) =>
    (row || []).some((cell) => normalizedPrimaryAliases.has(normalizeHeader(cell)))
  )
}

// Supports both station exports (waybill + shelf) and legacy imports (phone/name/pickup code).
export function parsePickupImportMatrix(matrix) {
  if (!Array.isArray(matrix)) return []
  const headerIdx = findHeaderRow(matrix)
  if (headerIdx === -1) return []

  const headers = matrix[headerIdx] || []
  const columns = Object.fromEntries(
    Object.entries(FIELD_ALIASES).map(([field, aliases]) => [field, findColumn(headers, aliases)])
  )

  const records = []
  for (let index = headerIdx + 1; index < matrix.length; index++) {
    const row = matrix[index] || []
    const cell = (field) => (columns[field] >= 0 ? normalizeText(row[columns[field]]) : '')
    const mailNo = normalizeMailNo(cell('mailNo'))
    const rawMailNo = normalizeText(cell('mailNo')).toUpperCase() // 原始运单号：多件包裹（如 JDVA...-1-2-）尾缀不同，不能当作重复
    const shelfNo = cell('shelfNo')
    const phone = normalizePhone(cell('phone'))
    const pickupCode = cell('pickupCode') || (shelfNo && mailNo ? buildPickupCode(shelfNo, mailNo) : '')
    const packageStatus = cell('packageStatus')
    const pickedInfo = detectPickedStatus(packageStatus)

    if (!pickupCode) continue
    if (phone && !/^\d{7,15}$/.test(phone)) continue
    if (!phone && !/^[A-Za-z0-9-]{6,40}$/.test(mailNo)) continue

    records.push({
      phone,
      recipientName: cell('recipientName'),
      pickupCode,
      mailNo,
      shelfNo,
      expressCompany: cell('expressCompany'),
      packageStatus,
      inboundTime: cell('inboundTime'),
      isPresaleDownstream: normalizePresaleDownstream(cell('isPresaleDownstream')),
      status: pickedInfo.status,
      pickupTime: pickedInfo.pickupTime,
      rawMailNo,
    })
  }

  // 文件内去重：原始运单号完全相同才视为重复，只保留第一条（无运单号的记录保留）
  // 注意：不能用归一化后的 mailNo 去重，否则会把京东等多件包裹（尾缀 -1-2- / -2-2- 不同）误删
  const seenRawMailNo = new Set()
  const uniqueRecords = []
  for (let index = 0; index < records.length; index++) {
    const key = records[index].rawMailNo
    if (key && seenRawMailNo.has(key)) continue
    if (key) seenRawMailNo.add(key)
    uniqueRecords.push(records[index])
  }
  return uniqueRecords
}

export { FIELD_ALIASES }
