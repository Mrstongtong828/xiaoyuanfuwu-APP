import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx'
import {
  normalizePresaleDownstream,
  parsePickupImportMatrix,
} from '../src/utils/pickupImport.js'

test('parses the real station export fields', () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url))
  const workbook = XLSX.readFile(path.join(currentDir, '..', 'test-data', '20260728-20260803(1).xls'), {
    cellDates: true,
  })
  const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {
    header: 1,
    defval: '',
    raw: false,
  })
  const records = parsePickupImportMatrix(matrix)

  assert.equal(records.length, 2085)
  assert.deepEqual(records[0], {
    phone: '',
    recipientName: '',
    pickupCode: '2-37556',
    mailNo: 'SF5111668357556',
    shelfNo: '2-3',
    expressCompany: '顺丰速运',
    packageStatus: '已到站2026-08-03 14:36:37',
    inboundTime: '2026-08-03 14:36:26',
    isPresaleDownstream: false,
    status: '',
    pickupTime: '',
    rawMailNo: 'SF5111668357556',
  })
  assert.equal(records[4].isPresaleDownstream, true)
})

test('recognizes Chinese and English aliases with tri-state values', () => {
  const records = parsePickupImportMatrix([
    ['recipientName', 'mobile', 'pickupCode', 'waybillNo', 'logisticsCompany', 'logisticsStatus', 'storageTime', 'presaleDownstream'],
    ['张三', '13800138000', 'A-01', 'yt123456789', '圆通', '已入库', '2026-08-04 10:00:00', 'yes'],
    ['李四', '13900139000', 'B-02', 'sf987654321', '顺丰', '运输中', '', 'unknown'],
  ])

  assert.equal(records[0].mailNo, 'YT123456789')
  assert.equal(records[0].isPresaleDownstream, true)
  assert.equal(records[1].isPresaleDownstream, null)
})

test('detects picked status from package status text', () => {
  const records = parsePickupImportMatrix([
    ['运单号', '货架号', '包裹状态'],
    ['SF1234567890', '2-3', '已签收2026-08-04 10:30:00'],
    ['SF1234567891', '2-4', '已到站2026-08-03 14:36:37'],
  ])
  assert.equal(records[0].status, 'picked')
  assert.equal(records[0].pickupTime, '2026-08-04 10:30:00')
  assert.equal(records[1].status, '')
})

test('deduplicates only exact same raw mailNo; keeps multi-piece parcels', () => {
  const records = parsePickupImportMatrix([
    ['手机号', '姓名', '取件码', '运单号', '货架号'],
    ['13800138000', '张三', 'A-01', 'SF1234567890', '2-3'],
    ['13800138001', '李四', 'A-02', 'sf1234567890', '2-4'], // 完全相同（大小写不同）→ 去重
    ['13800138002', '王五', 'A-03', 'JDVA028788068354-1-2-', '7-6'], // 京东多件：尾缀不同 → 保留
    ['13800138003', '赵六', 'A-04', 'JDVA028788068354-2-2-', '1-1'], // 京东多件：尾缀不同 → 保留
    ['13800138004', '钱七', 'A-05', '', '9-9'], // 无运单号 → 保留
  ])
  assert.equal(records.length, 4)
  assert.equal(records[0].mailNo, 'SF1234567890')
  assert.equal(records[1].mailNo, 'JDVA028788068354')
  assert.equal(records[2].mailNo, 'JDVA028788068354')
  assert.equal(records[3].mailNo, '')
})

test('normalizes common presale downstream values', () => {
  assert.equal(normalizePresaleDownstream('已下沉'), true)
  assert.equal(normalizePresaleDownstream('否'), false)
  assert.equal(normalizePresaleDownstream(false), false)
  assert.equal(normalizePresaleDownstream(''), null)
})
