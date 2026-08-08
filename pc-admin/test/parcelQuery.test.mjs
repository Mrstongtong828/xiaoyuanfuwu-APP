import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mergeParcelRecords,
  normalizeSensitiveInfo,
  queryCainiaoParcels,
  validateMailNo,
  validatePhoneSuffix,
} from '../scripts/cainiao-sync/parcel-query.mjs'

test('parcel query accepts exactly four phone suffix digits', () => {
  assert.equal(validatePhoneSuffix('8000'), '8000')
  assert.throws(() => validatePhoneSuffix('800'), /手机号后 4 位/)
  assert.throws(() => validatePhoneSuffix(' 8000 '), /手机号后 4 位/)
  assert.throws(() => validatePhoneSuffix('abcd'), /手机号后 4 位/)
})

test('automatic enrichment accepts only a complete waybill number', () => {
  assert.equal(validateMailNo(' yt0000123456 '), 'YT0000123456')
  assert.equal(validateMailNo('JDVA00000001-1-2-'), 'JDVA00000001-1-2-')
  assert.throws(() => validateMailNo('1234'), /完整运单号/)
  assert.throws(() => validateMailNo('YT 0000123456'), /完整运单号/)
})

test('parcel query joins Excel fields only for a unique waybill match', () => {
  const sensitive = [{
    mailNo: 'YT0000123456',
    recipientName: '测试收件人',
    phone: '13900008000',
    phoneSuffix: '8000',
  }]
  const baseRecord = {
    mailNo: 'yt0000123456',
    recipientName: '',
    phone: '',
    pickupCode: 'A-123456',
    shelfNo: 'A-12',
    expressCompany: '测试快递',
    packageStatus: '已到站',
    internalValue: 'must-not-leak',
  }

  assert.deepEqual(mergeParcelRecords([baseRecord], sensitive), [{
    mailNo: 'YT0000123456',
    recipientName: '测试收件人',
    phone: '13900008000',
    phoneSuffix: '8000',
    pickupCode: 'A-123456',
    shelfNo: 'A-12',
    lockerLocation: 'A-12',
    expressCompany: '测试快递',
    packageStatus: '已到站',
    inboundTime: '',
    isPresaleDownstream: null,
    status: '',
    pickupTime: '',
    excelMatchStatus: 'matched',
  }])

  const ambiguous = mergeParcelRecords([baseRecord, { ...baseRecord, shelfNo: 'B-99' }], sensitive)[0]
  assert.equal(ambiguous.excelMatchStatus, 'ambiguous')
  assert.equal(ambiguous.shelfNo, undefined)
  assert.equal(JSON.stringify(ambiguous).includes('must-not-leak'), false)

  const missing = mergeParcelRecords([], sensitive)[0]
  assert.equal(missing.excelMatchStatus, 'not_found')
  assert.equal(missing.phone, '13900008000')
})

test('parcel query normalizes only authorized contact fields', () => {
  const result = normalizeSensitiveInfo({
    success: true,
    bizError: false,
    data: {
      mailNo: ' yt0000123456 ',
      needNc: false,
      receiverMobile: '139-0000-8000',
      receiverName: '测试收件人',
      unrelatedToken: 'must-not-leak',
    },
  }, '8000')

  assert.deepEqual(result, {
    mailNo: 'YT0000123456',
    recipientName: '测试收件人',
    phone: '13900008000',
    phoneSuffix: '8000',
  })
  assert.equal(JSON.stringify(result).includes('must-not-leak'), false)
  assert.throws(() => normalizeSensitiveInfo({ success: false }, '8000'), /敏感信息查询失败/)
  assert.throws(() => normalizeSensitiveInfo({ success: true, data: { needNc: true } }, '8000'), /人工验证/)
  assert.throws(() => normalizeSensitiveInfo({
    success: true,
    data: { mailNo: 'YT0000123456', receiverMobile: '13900009999', receiverName: '测试收件人' },
  }, '8000'), /手机号后 4 位不一致/)
})

test('parcel query drives phone and waybill browser flows through the same interface', async () => {
  const observed = { phoneValues: [], mailNoValues: [], searches: 0, detailClicks: 0 }
  const detailResponse = {
    url: () => 'https://example.test/api/order/querySensitiveInfo.do?stationOrderCode=SYNTHETIC_ORDER_1',
    json: async () => ({
      success: true,
      bizError: false,
      data: {
        mailNo: 'YT0000123456',
        needNc: false,
        receiverMobile: '13900008000',
        receiverName: '测试收件人',
      },
    }),
  }
  const detailButton = {
    first() { return this },
    count: async () => 1,
    click: async () => { observed.detailClicks += 1 },
  }
  const row = {
    getAttribute: async () => '{"stationOrderCode":"SYNTHETIC_ORDER_1"}',
    locator: () => detailButton,
  }
  const rows = {
    count: async () => 1,
    nth: () => row,
  }
  const phoneInput = {
    first() { return this },
    count: async () => 1,
    fill: async (value) => { observed.phoneValues.push(value) },
  }
  const mailNoInput = {
    first() { return this },
    count: async () => 1,
    fill: async (value) => { observed.mailNoValues.push(value) },
  }
  const searchButton = {
    first() { return this },
    count: async () => 1,
    click: async () => { observed.searches += 1 },
  }
  const absent = {
    first() { return this },
    count: async () => 0,
  }
  const page = {
    url: () => 'https://example.test/poststation/billSearch.htm',
    locator: (selector) => ({
      '#orderPhone, input[name="mobilePhone"]': phoneInput,
      '#orderMailNo, input[name="mailNo"]': mailNoInput,
      '.btn-search': searchButton,
      '.order-body tr': rows,
      '.ip-close:visible': absent,
    }[selector] || absent),
    waitForNavigation: async () => null,
    waitForResponse: async (predicate) => {
      assert.equal(predicate(detailResponse), true)
      return detailResponse
    },
    waitForTimeout: async () => {},
  }

  const phoneResult = await queryCainiaoParcels(page, {
    phoneSuffix: '8000',
    baseRecords: [{ mailNo: 'YT0000123456', pickupCode: 'A-123456', shelfNo: 'A-12' }],
  })
  const waybillResult = await queryCainiaoParcels(page, {
    mailNo: 'YT0000123456',
    baseRecords: [{ mailNo: 'YT0000123456', pickupCode: 'A-123456', shelfNo: 'A-12' }],
  })

  assert.equal(observed.phoneValues.includes('8000'), true)
  assert.equal(observed.mailNoValues.includes('YT0000123456'), true)
  assert.equal(observed.searches, 2)
  assert.equal(observed.detailClicks, 2)
  for (const result of [phoneResult, waybillResult]) {
    assert.equal(result.totalMatches, 1)
    assert.equal(result.truncated, false)
    assert.equal(result.list[0].recipientName, '测试收件人')
    assert.equal(result.list[0].phone, '13900008000')
    assert.equal(result.list[0].pickupCode, 'A-123456')
    assert.equal(result.list[0].excelMatchStatus, 'matched')
  }
})
