function normalizeKey(value) {
  return String(value || '').trim().toUpperCase()
}

function partitionExistingWaybills(records, existingDocuments) {
  const existingByMailNo = new Map()
  for (const document of existingDocuments || []) {
    const key = normalizeKey(document.mailNo)
    if (!key) continue
    const matches = existingByMailNo.get(key) || []
    matches.push(document)
    existingByMailNo.set(key, matches)
  }

  const newRecords = []
  const updates = []
  let skippedCount = 0
  for (const record of records || []) {
    const matches = existingByMailNo.get(normalizeKey(record.mailNo)) || []
    if (!matches.length) {
      newRecords.push(record)
      continue
    }
    if (matches.length !== 1) {
      skippedCount += 1
      continue
    }

    const existing = matches[0]
    const data = {}
    const incomingPhone = String(record.phone || '').replace(/\D/g, '')
    const existingPhone = String(existing.phone || '').replace(/\D/g, '')
    const incomingName = String(record.recipientName || '').trim()
    const existingName = String(existing.recipientName || '').trim()
    if (!existingPhone && /^\d{7,15}$/.test(incomingPhone)) {
      data.phone = incomingPhone
      data.phoneSuffix = incomingPhone.slice(-4)
    }
    if (!existingName && incomingName) data.recipientName = incomingName
    if (Object.keys(data).length) updates.push({ id: existing._id, data })
    else skippedCount += 1
  }
  return { newRecords, updates, skippedCount }
}

module.exports = { partitionExistingWaybills }
