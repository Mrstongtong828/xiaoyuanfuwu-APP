import { ok, fail, paginate, parseBody } from './_util'

// Mock starts empty so the admin page never presents fake parcel data.
// Imported records are still kept in memory for local workflow testing.
const list = []
const pickupRules = [] // 取件码规则（内存态）
const auditLogs = [] // 查询审计（内存态）

function maskSecret(value) {
  const text = String(value || '')
  if (!text) return ''
  if (text.length <= 4) return '****'
  return `${text.slice(0, 2)}****${text.slice(-4)}`
}

function maskName(name) {
  const value = String(name || '').trim()
  if (!value) return '**'
  if (value.length === 1) return `${value}*`
  if (value.length === 2) return `${value[0]}*`
  return `${value[0]}*${value.slice(-1)}`
}

export function setupPickupMock(mock) {
  mock.onGet('/api/pickup/page').reply((config) => {
    const { page, pageSize, keyword, status, batchId } = config.params || {}
    let filtered = list
    if (keyword) {
      filtered = filtered.filter((i) =>
        i.recipientName.includes(keyword) ||
        i.phone.includes(keyword) ||
        i.pickupCode.includes(keyword) ||
        (i.mailNo || '').includes(keyword)
      )
    }
    if (status) filtered = filtered.filter((i) => i.status === status)
    if (batchId) filtered = filtered.filter((i) => i.batchId === batchId)
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPost('/api/pickup/batchImport').reply((config) => {
    const { records, batchId } = parseBody(config)
    const newRecords = records.map((r, idx) => ({
      _id: `mock_pickup_imported_${Date.now()}_${idx}`,
      phone: r.phone || '',
      phoneSuffix: r.phone ? String(r.phone).slice(-4) : '',
      recipientName: r.recipientName || '',
      pickupCode: r.pickupCode,
      mailNo: r.mailNo || '',
      shelfNo: r.shelfNo || '',
      expressCompany: r.expressCompany || '',
      packageStatus: r.packageStatus || '',
      inboundTime: r.inboundTime || '',
      isPresaleDownstream: r.isPresaleDownstream ?? null,
      status: r.status === 'picked' ? 'picked' : 'pending',
      pickupTime: r.pickupTime || '',
      batchId: batchId || `BATCH_${Date.now()}`,
      createTime: new Date().toLocaleString(),
      updateTime: new Date().toLocaleString(),
    }))
    // 与已导入列表按运单号去重（文件内完全相同运单号由前端解析器去重）
    const existingMailNos = new Set(list.map((item) => item.mailNo).filter(Boolean))
    const unique = newRecords.filter((record) => !record.mailNo || !existingMailNos.has(record.mailNo))
    const skippedCount = newRecords.length - unique.length
    list.push(...unique)
    return ok({ insertedCount: unique.length, skippedCount, batchId }, `成功导入 ${unique.length} 条记录`)
  })

  mock.onGet('/api/pickup/rules').reply(() => ok({ list: pickupRules }))

  mock.onPost('/api/pickup/rules').reply((config) => {
    const record = parseBody(config)
    const name = String(record.name || '').trim()
    const expression = String(record.expression || '').trim()
    if (!name) return fail('请填写规则名称')
    if (expression !== 'shelf+tail') return fail('目前仅支持规则表达式：货架号+尾号')
    if (record.id) {
      const target = pickupRules.find((item) => item._id === record.id)
      if (!target) return fail('规则不存在')
      target.name = name
      target.expression = expression
      target.enabled = record.enabled !== false
      target.updatedAt = new Date().toLocaleString()
      return ok(target, '规则已保存')
    }
    const doc = {
      _id: `mock_rule_${Date.now()}`,
      ruleId: `rule_${Date.now()}`,
      name,
      expression,
      enabled: record.enabled !== false,
      version: Math.floor(Date.now() / 1000),
      updatedAt: new Date().toLocaleString(),
    }
    pickupRules.unshift(doc)
    return ok(doc, '规则已保存')
  })

  mock.onGet('/api/pickup/audit').reply((config) => {
    const { page, pageSize } = config.params || {}
    return ok(paginate(auditLogs, { page, pageSize }))
  })

  mock.onPost('/api/pickup/confirm').reply((config) => {
    const { id } = parseBody(config)
    const record = list.find((item) => item._id === id)
    if (!record) return [404, { success: false, data: null, msg: '取件码不存在' }]
    if (record.status === 'picked') return ok(record, '该包裹已被取走')
    record.status = 'picked'
    record.pickupTime = new Date().toLocaleString()
    record.updateTime = new Date().toLocaleString()
    return ok(record, '取件成功')
  })

  mock.onPost('/api/pickup/create').reply((config) => {
    const record = parseBody(config)
    const normalized = {
      phone: String(record.phone || '').trim().replace(/.0$/, '').replace(/\D/g, ''),
      recipientName: String(record.recipientName || '').trim(),
      pickupCode: String(record.pickupCode || '').trim(),
      mailNo: String(record.mailNo || '').trim().toUpperCase(),
      shelfNo: String(record.shelfNo || '').trim(),
      expressCompany: String(record.expressCompany || '').trim(),
      packageStatus: String(record.packageStatus || '').trim(),
      inboundTime: String(record.inboundTime || '').trim(),
      isPresaleDownstream: record.isPresaleDownstream ?? null,
    }
    const hasPhone = /^\d{7,15}$/.test(normalized.phone)
    const hasMailNo = /^[A-Za-z0-9-]{6,40}$/.test(normalized.mailNo)
    if (!normalized.pickupCode) return fail('请填写取件码')
    if (!hasPhone && !hasMailNo) return fail('运单号或手机号至少填写一项')
    if (normalized.mailNo && list.some((item) => item.mailNo === normalized.mailNo)) {
      return fail(`运单号 ${normalized.mailNo} 已存在，请勿重复录入`)
    }
    const doc = {
      _id: `mock_pickup_manual_${Date.now()}`,
      ...normalized,
      phoneSuffix: normalized.phone ? normalized.phone.slice(-4) : '',
      mailNoSuffix: normalized.mailNo ? normalized.mailNo.slice(-4) : '',
      status: 'pending',
      pickupTime: '',
      batchId: String(record.batchId || '').trim() || 'MANUAL',
      source: 'import',
      createTime: new Date().toLocaleString(),
      updateTime: new Date().toLocaleString(),
    }
    list.unshift(doc)
    return ok(doc, '新增成功')
  })

  mock.onGet('/api/pickup/batchList').reply(() => {
    const batchMap = {}
    list.forEach((item) => {
      if (!batchMap[item.batchId]) {
        batchMap[item.batchId] = { _id: item.batchId, count: 0, pendingCount: 0, pickedCount: 0, latestTime: '' }
      }
      batchMap[item.batchId].count++
      if (item.status === 'pending') batchMap[item.batchId].pendingCount++
      else batchMap[item.batchId].pickedCount++
      // 记录最新时间
      const t = item.createTime || ''
      if (t > batchMap[item.batchId].latestTime) batchMap[item.batchId].latestTime = t
    })
    // 按最新时间倒序
    const sorted = Object.values(batchMap).sort((a, b) => (b.latestTime || '').localeCompare(a.latestTime || ''))
    return ok({ list: sorted })
  })

  mock.onPost('/api/pickup/clearBatch').reply((config) => {
    const { batchId } = parseBody(config)
    const before = list.length
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].batchId === batchId) list.splice(i, 1)
    }
    const deleted = before - list.length
    return ok({ deleted }, `已清除 ${deleted} 条记录`)
  })

  mock.onDelete('/api/pickup').reply((config) => {
    const id = config.params?.id
    const idx = list.findIndex((i) => i._id === id)
    if (idx > -1) list.splice(idx, 1)
    return ok(null, '删除成功')
  })

  // ============ 菜鸟对接（Mock 仅本地模拟，不调真实接口）============
  mock.onGet('/api/pickup/cainiao/config').reply(() =>
    ok({
      configured: false,
      source: 'none',
      enabled: false,
      appKey: '',
      session: '',
      stationId: '',
      cacheTtlMs: 300000,
    })
  )

  mock.onPost('/api/pickup/cainiao/config').reply((config) => {
    const body = parseBody(config)
    return ok(
      {
        configured: !!body.enabled,
        appKey: maskSecret(body.appKey),
        session: maskSecret(body.session),
        stationId: body.stationId || '',
      },
      'Mock 模式：配置仅保存在本地会话，切换 cloud 模式后才会真正生效'
    )
  })

  mock.onPost('/api/pickup/cainiao/test').reply(() =>
    ok({
      ok: false,
      stage: 'not-configured',
      message: 'Mock 模式不支持真实菜鸟接口测试，请切换到 cloud 模式',
    })
  )

  mock.onPost('/api/pickup/cainiao/clean').reply(() =>
    ok({ removedTotal: 0, retentionDays: 7 }, 'Mock 模式：跳过过期缓存清理')
  )

  mock.onGet('/api/pickup/cainiao/clean-logs').reply(() =>
    ok({ list: [], total: 0 })
  )

  mock.onPost('/api/pickup/cainiao/notify-test').reply(() =>
    ok({ skipped: true, message: 'Mock 模式：未配置订阅消息通知' }, 'Mock 模式：跳过通知测试')
  )

  mock.onPost('/api/pickup/cainiao/query').reply((config) => {
    const { phoneSuffix, mailNo } = parseBody(config)
    const found = list.filter((item) => {
      if (item.status !== 'pending') return false
      if (phoneSuffix) return item.phoneSuffix === phoneSuffix
      if (mailNo) return (item.mailNo || '') === mailNo
      return false
    })
    return ok({
      list: found.map((item) => ({
        _id: item._id,
        recipientName: maskName(item.recipientName),
        pickupCode: item.pickupCode,
        expressCompany: item.expressCompany || '快递包裹',
        lockerLocation: item.lockerLocation || '待分配柜位',
        createTime: item.createTime,
        mailNo: item.mailNo || '',
        source: 'mock',
      })),
      total: found.length,
      source: 'mock',
      configured: false,
    }, phoneSuffix || mailNo ? '查询成功' : '请输入关键词')
  })
}



