const test = require('node:test')
const assert = require('node:assert/strict')
const {
  deduplicateRecords,
  isDuplicateKeyError,
  partitionExistingWaybills,
} = require('../校园小程序前端/cloudfunctions/pickupSyncIngest/ingest-core.cjs')
const {
  partitionExistingWaybills: partitionAdminExistingWaybills,
} = require('../校园小程序前端/cloudfunctions/pickup/batch-import-core.cjs')

test('sync ingest de-duplicates records by pickup code and mail number', () => {
  const result = deduplicateRecords([
    { mailNo: 'SF100', pickupCode: 'A-001' },
    { mailNo: 'sf100', pickupCode: 'A-002' },
    { mailNo: 'JD200', pickupCode: 'a-001' },
    { mailNo: 'YT300', pickupCode: 'A-003' },
  ])
  assert.deepEqual(result.records, [
    { mailNo: 'SF100', pickupCode: 'A-001' },
    { mailNo: 'YT300', pickupCode: 'A-003' },
  ])
  assert.equal(result.skippedCount, 2)
})

test('sync ingest identifies CloudBase duplicate-key write failures', () => {
  assert.equal(isDuplicateKeyError(new Error('E11000 duplicate key error idx_pickup_code_unique')), true)
  assert.equal(isDuplicateKeyError(new Error('network timeout')), false)
})

test('sync ingest fills only missing contacts on an existing waybill', () => {
  const incoming = [
    { mailNo: 'YT100', phone: '13900008000', recipientName: '补全联系人', pickupCode: 'A-01' },
    { mailNo: 'YT200', phone: '13700006000', recipientName: '不得覆盖', pickupCode: 'A-02' },
    { mailNo: 'YT300', phone: '13600005000', recipientName: '新联系人', pickupCode: 'A-03' },
  ]
  const result = partitionExistingWaybills(incoming, [
    { _id: 'doc_1', mailNo: 'yt100', phone: '', recipientName: '' },
    { _id: 'doc_2', mailNo: 'YT200', phone: '13500004000', recipientName: '原联系人' },
  ])

  assert.deepEqual(result.newRecords, [incoming[2]])
  assert.deepEqual(result.updates, [{
    id: 'doc_1',
    data: { phone: '13900008000', phoneSuffix: '8000', recipientName: '补全联系人' },
  }])
  assert.equal(result.skippedCount, 1)
})

test('admin batch import applies the same missing-contact update rule', () => {
  const incoming = [{ mailNo: 'YT100', phone: '13900008000', recipientName: '补全联系人' }]
  const existing = [{ _id: 'doc_1', mailNo: 'yt100', phone: '', recipientName: '' }]
  assert.deepEqual(partitionAdminExistingWaybills(incoming, existing), {
    newRecords: [],
    updates: [{ id: 'doc_1', data: { phone: '13900008000', phoneSuffix: '8000', recipientName: '补全联系人' } }],
    skippedCount: 0,
  })
})
