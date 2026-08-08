export function validatePhoneSuffix(value) {
  const phoneSuffix = String(value ?? '')
  if (!/^\d{4}$/.test(phoneSuffix)) {
    throw new Error('手机号后 4 位格式不正确')
  }
  return phoneSuffix
}

export function validateMailNo(value) {
  const mailNo = String(value ?? '').trim().toUpperCase()
  if (!/^[A-Z0-9-]{6,40}$/.test(mailNo)) {
    throw new Error('请提供有效的完整运单号')
  }
  return mailNo
}

export function normalizeSensitiveInfo(payload, expectedQuery) {
  const expected = typeof expectedQuery === 'string'
    ? { phoneSuffix: expectedQuery }
    : (expectedQuery || {})
  const expectedPhoneSuffix = expected.phoneSuffix ? validatePhoneSuffix(expected.phoneSuffix) : ''
  const expectedMailNo = expected.mailNo ? validateMailNo(expected.mailNo) : ''
  if (!payload || payload.success !== true || payload.bizError === true) {
    throw new Error('菜鸟敏感信息查询失败')
  }
  if (payload.data?.needNc === true) {
    const error = new Error('菜鸟要求人工验证，请为该账号重新建立登录并完成验证')
    error.code = 'NEEDS_VERIFICATION'
    throw error
  }

  const mailNo = String(payload.data?.mailNo ?? '').trim().toUpperCase()
  const recipientName = String(payload.data?.receiverName ?? '').trim()
  const phone = String(payload.data?.receiverMobile ?? '').replace(/\D/g, '')
  if (!mailNo || !recipientName || !/^\d{7,15}$/.test(phone)) {
    throw new Error('菜鸟敏感信息响应缺少有效的姓名、手机号或运单号')
  }
  if (expectedPhoneSuffix && !phone.endsWith(expectedPhoneSuffix)) {
    throw new Error('菜鸟返回的手机号后 4 位不一致')
  }
  if (expectedMailNo && mailNo !== expectedMailNo) {
    throw new Error('菜鸟返回的运单号与查询条件不一致')
  }

  return { mailNo, recipientName, phone, phoneSuffix: phone.slice(-4) }
}

function waybillKey(value) {
  return String(value ?? '').trim().toUpperCase()
}

export function mergeParcelRecords(baseRecords, sensitiveRecords) {
  const recordsByWaybill = new Map()
  for (const record of Array.isArray(baseRecords) ? baseRecords : []) {
    const key = waybillKey(record?.rawMailNo || record?.mailNo)
    if (!key) continue
    const matches = recordsByWaybill.get(key) || []
    matches.push(record)
    recordsByWaybill.set(key, matches)
  }

  return (Array.isArray(sensitiveRecords) ? sensitiveRecords : []).map((sensitive) => {
    const normalizedSensitive = {
      mailNo: waybillKey(sensitive?.mailNo),
      recipientName: String(sensitive?.recipientName ?? '').trim(),
      phone: String(sensitive?.phone ?? '').replace(/\D/g, ''),
      phoneSuffix: String(sensitive?.phoneSuffix ?? ''),
    }
    const matches = recordsByWaybill.get(normalizedSensitive.mailNo) || []
    if (matches.length !== 1) {
      return {
        ...normalizedSensitive,
        excelMatchStatus: matches.length ? 'ambiguous' : 'not_found',
      }
    }

    const base = matches[0]
    const shelfNo = String(base.shelfNo ?? '').trim()
    return {
      ...normalizedSensitive,
      pickupCode: String(base.pickupCode ?? '').trim(),
      shelfNo,
      lockerLocation: shelfNo,
      expressCompany: String(base.expressCompany ?? '').trim(),
      packageStatus: String(base.packageStatus ?? '').trim(),
      inboundTime: String(base.inboundTime ?? '').trim(),
      isPresaleDownstream: typeof base.isPresaleDownstream === 'boolean' ? base.isPresaleDownstream : null,
      status: String(base.status ?? '').trim(),
      pickupTime: String(base.pickupTime ?? '').trim(),
      excelMatchStatus: 'matched',
    }
  })
}

function findStationOrderCode(value) {
  if (!value) return ''
  try {
    const parsed = JSON.parse(value)
    const visit = (current) => {
      if (!current || typeof current !== 'object') return ''
      if (typeof current.stationOrderCode === 'string') return current.stationOrderCode
      for (const nested of Object.values(current)) {
        const found = visit(nested)
        if (found) return found
      }
      return ''
    }
    return visit(parsed)
  } catch {
    const match = String(value).match(/stationOrderCode["'\s:=]+([A-Za-z0-9_-]+)/)
    return match?.[1] || ''
  }
}

function isMatchingSensitiveResponse(response, stationOrderCode) {
  try {
    const url = new URL(response.url())
    if (!url.pathname.endsWith('/api/order/querySensitiveInfo.do')) return false
    return !stationOrderCode || url.searchParams.get('stationOrderCode') === stationOrderCode
  } catch {
    return false
  }
}

export async function queryCainiaoParcels(page, options = {}) {
  const phoneSuffix = options.phoneSuffix ? validatePhoneSuffix(options.phoneSuffix) : ''
  const mailNo = phoneSuffix ? '' : validateMailNo(options.mailNo)
  const maxResults = Math.max(1, Math.min(20, Number(options.maxResults) || 20))
  const phoneInput = page.locator('#orderPhone, input[name="mobilePhone"]').first()
  const mailNoInput = page.locator('#orderMailNo, input[name="mailNo"]').first()
  const input = phoneSuffix ? phoneInput : mailNoInput
  if (!(await input.count())) throw new Error(phoneSuffix ? '菜鸟查件页缺少手机号查询框' : '菜鸟查件页缺少运单号查询框')
  if (phoneSuffix && await mailNoInput.count()) await mailNoInput.fill('')
  if (mailNo && await phoneInput.count()) await phoneInput.fill('')
  await input.fill(phoneSuffix || mailNo)

  const searchButton = page.locator('.btn-search').first()
  if (!(await searchButton.count())) throw new Error('菜鸟查件页缺少查询按钮')
  const navigation = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null)
  await searchButton.click()
  await navigation
  await page.waitForTimeout(800)
  if (/cnlogin\.cainiao\.com|login/i.test(page.url())) {
    const error = new Error('菜鸟登录会话已失效，需要重新登录')
    error.code = 'NEEDS_LOGIN'
    throw error
  }

  const rows = page.locator('.order-body tr')
  const totalMatches = await rows.count()
  const sensitiveRecords = []
  for (let index = 0; index < Math.min(totalMatches, maxResults); index++) {
    const row = rows.nth(index)
    const showMobile = row.locator('[data-tool="showMobile"]').first()
    if (!(await showMobile.count())) continue
    const stationOrderCode = findStationOrderCode(await row.getAttribute('data-nid'))
    const responsePromise = page.waitForResponse(
      (response) => isMatchingSensitiveResponse(response, stationOrderCode),
      { timeout: 20000 },
    )
    try {
      await showMobile.click()
    } catch (error) {
      responsePromise.catch(() => {})
      throw error
    }
    const response = await responsePromise
    sensitiveRecords.push(normalizeSensitiveInfo(await response.json(), { phoneSuffix, mailNo }))

    const closeButton = page.locator('.ip-close:visible').first()
    if (await closeButton.count()) await closeButton.click({ timeout: 1000 }).catch(() => {})
    await page.waitForTimeout(250)
  }

  const seenWaybills = new Set()
  const uniqueSensitiveRecords = sensitiveRecords.filter((record) => {
    if (seenWaybills.has(record.mailNo)) return false
    seenWaybills.add(record.mailNo)
    return true
  })
  return {
    list: mergeParcelRecords(options.baseRecords, uniqueSensitiveRecords),
    totalMatches,
    truncated: totalMatches > maxResults,
  }
}
