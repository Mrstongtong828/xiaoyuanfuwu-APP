import { queryCainiaoParcels } from './parcel-query.mjs'

function waybillKey(record) {
  return String(record?.rawMailNo || record?.mailNo || '').trim().toUpperCase()
}

function validContact(record) {
  const phone = String(record?.phone || '').replace(/\D/g, '')
  const recipientName = String(record?.recipientName || '').trim()
  return /^\d{7,15}$/.test(phone) && recipientName
    ? { phone, recipientName }
    : null
}

export function mergePreviousContacts(baseRecords, previousRecords) {
  const previousByWaybill = new Map()
  for (const record of Array.isArray(previousRecords) ? previousRecords : []) {
    const key = waybillKey(record)
    const contact = validContact(record)
    if (!key || !contact) continue
    const matches = previousByWaybill.get(key) || []
    matches.push(contact)
    previousByWaybill.set(key, matches)
  }

  return (Array.isArray(baseRecords) ? baseRecords : []).map((record) => {
    if (validContact(record)) return { ...record }
    const matches = previousByWaybill.get(waybillKey(record)) || []
    return matches.length === 1 ? { ...record, ...matches[0] } : { ...record }
  })
}

const ENRICHED_HEADERS = [
  '手机号', '姓名', '取件码', '运单号', '货架号', '物流公司',
  '包裹状态', '入库时间', '是否预售下沉', '取件状态', '取件时间',
]

export function createEnrichedMatrix(records) {
  const rows = (Array.isArray(records) ? records : []).map((record) => [
    String(record?.phone || '').replace(/\D/g, ''),
    String(record?.recipientName || '').trim(),
    String(record?.pickupCode || '').trim(),
    waybillKey(record),
    String(record?.shelfNo || '').trim(),
    String(record?.expressCompany || '').trim(),
    String(record?.packageStatus || '').trim(),
    String(record?.inboundTime || '').trim(),
    record?.isPresaleDownstream === true ? '是' : record?.isPresaleDownstream === false ? '否' : '',
    record?.status === 'picked' ? '已取件' : '待取件',
    String(record?.pickupTime || '').trim(),
  ])
  return [ENRICHED_HEADERS, ...rows]
}

export async function enrichParcelBatch(page, records, options = {}) {
  const queryParcel = options.queryParcel || queryCainiaoParcels
  const batchSize = Math.max(1, Math.min(500, Number(options.batchSize) || 100))
  const delayMs = Math.max(0, Math.min(10000, Number(options.delayMs) || 0))
  const resultRecords = (Array.isArray(records) ? records : []).map((record) => ({ ...record }))
  const candidateIndexes = resultRecords
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => !validContact(record) && waybillKey(record))
    .slice(0, batchSize)

  let enrichedCount = 0
  let processedCount = 0
  let stoppedCode = ''
  for (let offset = 0; offset < candidateIndexes.length; offset++) {
    const { record, index } = candidateIndexes[offset]
    const mailNo = waybillKey(record)
    let queried
    try {
      queried = await queryParcel(page, { mailNo, baseRecords: [record], maxResults: 2 })
    } catch (error) {
      processedCount += 1
      stoppedCode = String(error?.code || 'QUERY_ERROR')
      break
    }
    processedCount += 1
    const contact = validContact(queried.list?.[0])
    if (contact) {
      resultRecords[index] = { ...record, ...contact }
      enrichedCount += 1
    }
    if (typeof options.onProgress === 'function') {
      options.onProgress({ processedCount, enrichedCount, batchCount: candidateIndexes.length })
    }
    if (delayMs && offset < candidateIndexes.length - 1) await page.waitForTimeout(delayMs)
  }

  return {
    records: resultRecords,
    processedCount,
    enrichedCount,
    remainingCount: resultRecords.filter((record) => !validContact(record)).length,
    stoppedCode,
  }
}
