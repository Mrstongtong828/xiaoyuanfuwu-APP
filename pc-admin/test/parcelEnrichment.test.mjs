import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createEnrichedMatrix,
  enrichParcelBatch,
  mergePreviousContacts,
} from '../scripts/cainiao-sync/parcel-enrichment.mjs'
import { parsePickupImportMatrix } from '../scripts/cainiao-sync/pickupImport.js'

test('automatic enrichment resumes contacts by an exact unique waybill', () => {
  const baseRecords = [
    { rawMailNo: 'YT0000123456', mailNo: 'YT0000123456', phone: '', recipientName: '', pickupCode: 'A-01' },
    { rawMailNo: 'JDVA00000001-1-2-', mailNo: 'JDVA00000001', phone: '', recipientName: '', pickupCode: 'A-02' },
  ]
  const previousRecords = [
    { rawMailNo: 'yt0000123456', phone: '13900008000', recipientName: '测试收件人' },
    { rawMailNo: 'JDVA00000001-1-2-', phone: '13700006000', recipientName: '测试甲' },
    { rawMailNo: 'JDVA00000001-1-2-', phone: '13600005000', recipientName: '测试乙' },
  ]

  const result = mergePreviousContacts(baseRecords, previousRecords)
  assert.equal(result[0].phone, '13900008000')
  assert.equal(result[0].recipientName, '测试收件人')
  assert.equal(result[0].pickupCode, 'A-01')
  assert.equal(result[1].phone, '')
  assert.equal(result[1].recipientName, '')
})

test('automatic enrichment processes only the configured missing-contact batch', async () => {
  const queried = []
  const records = [
    { rawMailNo: 'YT0000000001', mailNo: 'YT0000000001', phone: '13900008000', recipientName: '已有联系人', pickupCode: 'A-01' },
    { rawMailNo: 'YT0000000002', mailNo: 'YT0000000002', phone: '', recipientName: '', pickupCode: 'A-02' },
    { rawMailNo: 'YT0000000003', mailNo: 'YT0000000003', phone: '', recipientName: '', pickupCode: 'A-03' },
  ]

  const result = await enrichParcelBatch({}, records, {
    batchSize: 1,
    delayMs: 0,
    queryParcel: async (_page, options) => {
      queried.push(options.mailNo)
      return {
        list: [{
          mailNo: options.mailNo,
          phone: '13700006000',
          recipientName: '新增联系人',
        }],
      }
    },
  })

  assert.deepEqual(queried, ['YT0000000002'])
  assert.equal(result.enrichedCount, 1)
  assert.equal(result.remainingCount, 1)
  assert.equal(result.records[0].recipientName, '已有联系人')
  assert.equal(result.records[1].recipientName, '新增联系人')
  assert.equal(result.records[1].phone, '13700006000')
  assert.equal(result.records[2].phone, '')
})

test('automatic enrichment preserves partial results when verification interrupts a batch', async () => {
  let calls = 0
  const result = await enrichParcelBatch({}, [
    { mailNo: 'YT0000000011', phone: '', recipientName: '', pickupCode: 'B-01' },
    { mailNo: 'YT0000000012', phone: '', recipientName: '', pickupCode: 'B-02' },
  ], {
    batchSize: 10,
    queryParcel: async (_page, options) => {
      calls += 1
      if (calls === 2) {
        const error = new Error('需要人工验证')
        error.code = 'NEEDS_VERIFICATION'
        throw error
      }
      return { list: [{ mailNo: options.mailNo, phone: '13600005000', recipientName: '测试联系人' }] }
    },
  })

  assert.equal(result.enrichedCount, 1)
  assert.equal(result.processedCount, 2)
  assert.equal(result.remainingCount, 1)
  assert.equal(result.stoppedCode, 'NEEDS_VERIFICATION')
  assert.equal(result.records[0].phone, '13600005000')
  assert.equal(result.records[1].phone, '')
})

test('automatic enrichment creates a complete Excel matrix without losing raw waybills', () => {
  const matrix = createEnrichedMatrix([{
    phone: '13900008000',
    recipientName: '测试收件人',
    pickupCode: 'A-01',
    rawMailNo: 'JDVA00000001-1-2-',
    mailNo: 'JDVA00000001',
    shelfNo: 'A-1',
    expressCompany: '测试快递',
    packageStatus: '已到站',
    inboundTime: '2026-08-08 09:00:00',
    isPresaleDownstream: false,
    status: 'pending',
    pickupTime: '',
  }])

  assert.deepEqual(matrix[0], [
    '手机号', '姓名', '取件码', '运单号', '货架号', '物流公司',
    '包裹状态', '入库时间', '是否预售下沉', '取件状态', '取件时间',
  ])
  assert.equal(matrix[1][0], '13900008000')
  assert.equal(matrix[1][1], '测试收件人')
  assert.equal(matrix[1][3], 'JDVA00000001-1-2-')
  assert.equal(matrix[1][8], '否')
  assert.equal(matrix[1][9], '待取件')
  const parsedAgain = parsePickupImportMatrix(matrix)
  assert.equal(parsedAgain[0].phone, '13900008000')
  assert.equal(parsedAgain[0].recipientName, '测试收件人')
  assert.equal(parsedAgain[0].rawMailNo, 'JDVA00000001-1-2-')
})
