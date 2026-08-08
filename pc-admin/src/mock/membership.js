import { ok, fail, paginate, parseBody } from './_util'

// ---------- 内存态数据 ----------

const nicknames = ['校园小达人', '学霸君', '运动健将', '文艺青年', '吃货一枚', '图书馆常客', '夜猫子', '阳光少年']
const colleges = ['计算机学院', '经管学院', '文学院', '机械学院', '外语学院', '艺术学院']

const DAY_MS = 24 * 60 * 60 * 1000
const nowTs = Date.now()

function fmtDate(ts) {
  const d = new Date(ts)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

const users = Array.from({ length: 28 }, (_, i) => {
  const isVip = i % 4 === 1 || i % 7 === 2
  const vipDayOffsets = [-20, 4, 18, 120, 300]
  const vipDayOffset = vipDayOffsets[i % vipDayOffsets.length]
  return {
    _id: `mock_user_${i + 1}`,
    openid: `mock_openid_${i + 1}`,
    nickname: nicknames[i % nicknames.length] + (i >= nicknames.length ? i : ''),
    avatarUrl: 'https://picsum.photos/seed/mu' + (i + 1) + '/64/64',
    phone: '13' + String(100000000 + i * 137).slice(0, 8),
    phoneVerified: i % 3 !== 0,
    standardAddress: ['梅园3栋502', '梅园3栋501', '松园2栋305', '竹园1栋110'][i % 4],
    college: colleges[i % colleges.length],
    studentNo: '2026' + String(10000 + i).padStart(5, '0'),
    status: i % 9 === 0 ? 'banned' : 'active',
    isVip,
    vipExpireAt: isVip ? new Date(nowTs + vipDayOffset * DAY_MS).toISOString() : null,
    freeQuotaTotal: 10,
    freeQuotaUsed: (i * 3) % 11,
    createTime: fmtDate(nowTs - i * 86400000),
    lastLoginTime: fmtDate(nowTs - i * 3600000),
  }
})

const orderStatuses = ['pending', 'approved', 'rejected']
const plans = [
  { id: 'year', name: '年度会员', amount: 9.9, days: 365, desc: '全年无限次查询', badge: '1年' },
  { id: 'college4', name: '4年会员', amount: 29.9, days: 1460, desc: '锁定大学本科生命周期', badge: '本科4年' },
]

const orders = Array.from({ length: 12 }, (_, i) => {
  const user = users[i % users.length]
  const plan = plans[i % plans.length]
  const status = orderStatuses[i % 3]
  return {
    _id: `mock_order_${i + 1}`,
    orderNo: `M2026080${(i % 9) + 1}${String(100 + i).slice(1)}${String.fromCharCode(65 + (i % 26))}`,
    userId: user._id,
    nickname: user.nickname,
    avatarUrl: user.avatarUrl,
    planId: plan.id,
    planName: plan.name,
    amount: plan.amount,
    days: plan.days,
    phone: user.phone,
    remark: i % 2 === 0 ? '已转账，请核对' : '',
    status,
    adminNote: status === 'approved' ? '账单核对无误，已开通' : status === 'rejected' ? '未查询到对应转账记录' : '',
    vipExpireAt: status === 'approved' ? new Date(nowTs + 300 * DAY_MS).toISOString() : null,
    createdAt: fmtDate(nowTs - i * 3600000 * 5),
    reviewedAt: status === 'pending' ? null : fmtDate(nowTs - i * 3600000 * 4),
  }
})

const ops = orders.filter((order) => order.status !== 'pending').map((order, i) => ({
  _id: `mock_op_${i + 1}`,
  openid: users[i]._id,
  nickname: users[i].nickname,
  avatarUrl: users[i].avatarUrl,
  action: order.status === 'approved' ? 'orderApprove' : 'orderReject',
  planId: order.planId,
  days: order.status === 'approved' ? order.days : 0,
  note: order.status === 'approved' ? `充值单 ${order.orderNo} 审核通过` : `充值单 ${order.orderNo} 已拒绝：未查询到转账`,
  operator: 'mock_admin',
  operatorName: '后台管理员',
  createdAt: order.reviewedAt,
}))

let config = {
  plans: plans.map((p) => ({ ...p })),
  freeQuotaTotal: 10,
  qrCodeUrl: '',
  contactText: '客服企业微信：campus-service（转账后请备注手机号）',
  notice: '人工核对通常 24 小时内完成，如长时间未处理请联系客服',
  enabled: true,
}

// ---------- 接口 ----------

export function setupMembershipMock(mock) {
  mock.onGet('/api/membership/dashboard').reply(() => {
    const activeMembers = users.filter((u) => u.isVip && new Date(u.vipExpireAt).getTime() > Date.now()).length
    const expiredMembers = users.filter((u) => u.isVip && new Date(u.vipExpireAt).getTime() <= Date.now()).length
    const expiring30 = users.filter((u) => {
      if (!u.isVip || !u.vipExpireAt) return false
      const days = Math.ceil((new Date(u.vipExpireAt).getTime() - Date.now()) / DAY_MS)
      return days > 0 && days <= 30
    }).length
    const approved = orders.filter((o) => o.status === 'approved')
    return ok({
      activeMembers,
      expiredMembers,
      expiring30,
      pendingOrders: orders.filter((o) => o.status === 'pending').length,
      approvedOrders: approved.length,
      revenue: Math.round(approved.reduce((sum, o) => sum + o.amount, 0) * 100) / 100,
    })
  })

  // 计费配置
  mock.onGet('/api/membership/config').reply(() => ok({ ...config, plans: config.plans.map((p) => ({ ...p })) }))
  mock.onPut('/api/membership/config').reply((req) => {
    const body = parseBody(req)
    const nextPlans = (Array.isArray(body.plans) ? body.plans : []).filter(
      (p) => p.id && p.name && Number(p.days) > 0
    ).map((p) => ({
      id: String(p.id).trim(),
      name: String(p.name).trim(),
      amount: Math.round(Number(p.amount || 0) * 100) / 100,
      days: Math.floor(Number(p.days)),
      desc: String(p.desc || '').slice(0, 60),
      badge: String(p.badge || '').slice(0, 20),
    }))
    config = {
      plans: nextPlans.length ? nextPlans : plans.map((p) => ({ ...p })),
      freeQuotaTotal: Math.max(0, Math.floor(Number(body.freeQuotaTotal) || 0)),
      qrCodeUrl: String(body.qrCodeUrl || '').trim(),
      contactText: String(body.contactText || '').slice(0, 500),
      notice: String(body.notice || '').slice(0, 500),
      enabled: body.enabled !== false,
    }
    return ok({ ...config, plans: config.plans.map((p) => ({ ...p })) }, '计费配置已保存')
  })

  // 充值审核单
  mock.onGet('/api/membership/orders').reply((req) => {
    const { page, pageSize, keyword, status } = req.params || {}
    let filtered = orders
    if (status) filtered = filtered.filter((o) => o.status === status)
    if (keyword) {
      const kw = String(keyword).toLowerCase()
      filtered = filtered.filter((o) =>
        o.orderNo.toLowerCase().includes(kw) ||
        o.phone.includes(kw) ||
        o.nickname.toLowerCase().includes(kw) ||
        o.planName.toLowerCase().includes(kw)
      )
    }
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPost('/api/membership/orders/approve').reply((req) => {
    const { id, adminNote } = parseBody(req)
    const order = orders.find((o) => o._id === id)
    if (!order) return fail('充值单不存在')
    if (order.status !== 'pending') return fail('该充值单已处理，请勿重复操作')
    order.status = 'approved'
    order.adminNote = adminNote || '账单核对无误，已开通'
    order.reviewedAt = fmtDate(Date.now())
    const user = users.find((u) => u._id === order.userId)
    if (user) {
      user.isVip = true
      user.vipExpireAt = new Date(nowTs + Number(order.days || 365) * DAY_MS).toISOString()
    }
    order.vipExpireAt = user ? user.vipExpireAt : null
    ops.unshift({
      _id: `mock_op_${Date.now()}`, openid: user?._id || '', nickname: user?.nickname || '未知用户',
      avatarUrl: user?.avatarUrl || '', action: 'orderApprove', planId: order.planId, days: order.days,
      note: `充值单 ${order.orderNo} 审核通过`, operator: 'mock_admin', operatorName: '后台管理员', createdAt: order.reviewedAt,
    })
    return ok(order, '已通过充值单，会员已开通')
  })

  mock.onPost('/api/membership/orders/reject').reply((req) => {
    const { id, adminNote } = parseBody(req)
    const order = orders.find((o) => o._id === id)
    if (!order) return fail('充值单不存在')
    if (order.status !== 'pending') return fail('该充值单已处理，请勿重复操作')
    if (!String(adminNote || '').trim()) return fail('请填写拒绝原因')
    order.status = 'rejected'
    order.adminNote = String(adminNote).trim()
    order.reviewedAt = fmtDate(Date.now())
    ops.unshift({
      _id: `mock_op_${Date.now()}`, openid: order.userId, nickname: order.nickname, avatarUrl: order.avatarUrl,
      action: 'orderReject', planId: order.planId, days: 0, note: `充值单 ${order.orderNo} 已拒绝：${order.adminNote}`,
      operator: 'mock_admin', operatorName: '后台管理员', createdAt: order.reviewedAt,
    })
    return ok(order, '已拒绝该充值单')
  })

  // 会员用户
  mock.onGet('/api/membership/users').reply((req) => {
    const { page, pageSize, keyword, isVip, status, expiryStatus } = req.params || {}
    let filtered = users
    if (keyword) {
      const kw = String(keyword).toLowerCase()
      filtered = filtered.filter((u) => u.nickname.toLowerCase().includes(kw) || u.phone.includes(kw))
    }
    const activeVip = (u) => u.isVip && new Date(u.vipExpireAt).getTime() > Date.now()
    if (isVip === 'true' || isVip === '1') filtered = filtered.filter(activeVip)
    if (isVip === 'false' || isVip === '0') filtered = filtered.filter((u) => !activeVip(u))
    if (status) filtered = filtered.filter((u) => u.status === (status === 'normal' ? 'active' : status))
    if (expiryStatus) filtered = filtered.filter((u) => {
      const days = u.vipExpireAt ? Math.ceil((new Date(u.vipExpireAt).getTime() - Date.now()) / DAY_MS) : null
      if (expiryStatus === 'active') return activeVip(u)
      if (expiryStatus === 'expired') return u.isVip && days <= 0
      if (expiryStatus === 'expiring7') return activeVip(u) && days <= 7
      if (expiryStatus === 'expiring30') return activeVip(u) && days > 7 && days <= 30
      return true
    })
    filtered = filtered.map((u) => ({
      ...u,
      membershipStatus: !u.isVip ? 'none' : !activeVip(u) ? 'expired' :
        Math.ceil((new Date(u.vipExpireAt).getTime() - Date.now()) / DAY_MS) <= 7 ? 'expiring7' :
        Math.ceil((new Date(u.vipExpireAt).getTime() - Date.now()) / DAY_MS) <= 30 ? 'expiring30' : 'active',
    }))
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onGet('/api/membership/ops').reply((req) => {
    const { page, pageSize, keyword, action } = req.params || {}
    let filtered = ops
    if (action) filtered = filtered.filter((item) => item.action === action)
    if (keyword) {
      const kw = String(keyword).toLowerCase()
      filtered = filtered.filter((item) => [item.nickname, item.note, item.operatorName, item.planId]
        .some((value) => String(value || '').toLowerCase().includes(kw)))
    }
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPost('/api/membership/users/vip').reply((req) => {
    const body = parseBody(req)
    const user = users.find((u) => u._id === body.userId)
    if (!user) return fail('用户不存在')
    const action = body.action
    if (!['grant', 'extend', 'revoke'].includes(action)) return fail('操作类型不合法')
    if (action === 'revoke') {
      user.isVip = false
      user.vipExpireAt = null
      ops.unshift({
        _id: `mock_op_${Date.now()}`, openid: user._id, nickname: user.nickname, avatarUrl: user.avatarUrl,
        action, planId: '', days: 0, note: body.note || '手动取消会员', operator: 'mock_admin',
        operatorName: '后台管理员', createdAt: fmtDate(Date.now()),
      })
      return ok(user, '已取消会员')
    }
    const plan = config.plans.find((p) => p.id === body.planId)
    const days = plan ? plan.days : Math.floor(Number(body.days) || 0)
    if (days <= 0) return fail('请选择套餐或填写有效天数')
    const base = action === 'extend' && user.vipExpireAt ? new Date(user.vipExpireAt).getTime() : Date.now()
    user.isVip = true
    user.vipExpireAt = new Date(base + days * DAY_MS).toISOString()
    ops.unshift({
      _id: `mock_op_${Date.now()}`, openid: user._id, nickname: user.nickname, avatarUrl: user.avatarUrl,
      action, planId: body.planId || '', days, note: body.note || '', operator: 'mock_admin',
      operatorName: '后台管理员', createdAt: fmtDate(Date.now()),
    })
    return ok(user, '会员已更新')
  })

  mock.onPost('/api/membership/users/quota').reply((req) => {
    const body = parseBody(req)
    const user = users.find((u) => u._id === body.userId)
    if (!user) return fail('用户不存在')
    user.freeQuotaUsed = Math.max(0, Math.floor(Number(body.used) || 0))
    ops.unshift({
      _id: `mock_op_${Date.now()}`, openid: user._id, nickname: user.nickname, avatarUrl: user.avatarUrl,
      action: 'resetQuota', planId: '', days: 0, note: `免费查询额度已重置为 ${user.freeQuotaUsed}`,
      operator: 'mock_admin', operatorName: '后台管理员', createdAt: fmtDate(Date.now()),
    })
    return ok(user, '免费额度已重置')
  })
}
