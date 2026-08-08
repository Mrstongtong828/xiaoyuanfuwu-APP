// cloudfunctions/membership/index.js
// 会员与计费系统云函数（半自动模式）
// ---------------------------------------------------------------------------
// 支付与开通方案：半自动/手动（个人开发者适用）
//   - 小程序端展示收款码 / 客服企业微信二维码；用户转账并备注手机号后，
//     在会员中心点击「提交充值审核」，生成待审核充值单。
//   - 运营人员在 PC 后台（会员管理）核对账单后，通过 orderApprove / userSetVip
//     手动把该用户 is_vip 置为 true 并顺延 vipExpireAt。
// 免费额度：新用户绑定后自动发放 10 次免费查询权益（login 云函数初始化，
//           pickup 云函数按用户扣减），见 core.js。
// ---------------------------------------------------------------------------

const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')
const core = require('./core')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

const USERS_COLLECTION = 'users'
const ORDERS_COLLECTION = 'membership_orders'
const CONFIG_COLLECTION = 'membership_config'
const OPS_LOG_COLLECTION = 'membership_ops_log'
const CONFIG_ID = 'main'

// ---------- 小工具 ----------

/** 转 ISO 字符串，保证跨端（小程序/Web）可解析 */
function iso(value) {
  if (!value) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'number') return new Date(value).toISOString()
  if (typeof value === 'object' && value.$date) return new Date(value.$date).toISOString()
  return String(value)
}

function pageParam(data, defaultSize = 20, maxSize = 100) {
  const rawPage = Number(data?.page)
  const rawSize = Number(data?.pageSize)
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1
  const pageSize = Number.isFinite(rawSize) ? Math.min(maxSize, Math.max(1, Math.floor(rawSize))) : defaultSize
  return { page, pageSize }
}

function getAdminAllowlist() {
  return String(
    process.env.MEMBERSHIP_ADMIN_IDS ||
    process.env.PICKUP_ADMIN_IDS ||
    process.env.PICKUP_ADMIN_OPENIDS ||
    ''
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

async function assertAdmin(callerId) {
  if (!callerId) throw new Error('请先登录后再操作')
  if (getAdminAllowlist().includes(callerId)) return

  const openidResult = await db.collection(USERS_COLLECTION)
    .where({ _openid: callerId, role: 'admin', status: 'active' })
    .limit(1)
    .get()
  if (openidResult.data.length) return

  const uidResult = await db.collection(USERS_COLLECTION)
    .where({ uid: callerId, role: 'admin', status: 'active' })
    .limit(1)
    .get()
  if (!uidResult.data.length) throw new Error('当前账号没有会员管理权限')
}

/** 读取计费配置，不存在则返回默认值 */
async function readConfig() {
  try {
    const res = await db.collection(CONFIG_COLLECTION).doc(CONFIG_ID).get()
    const doc = res.data || {}
    return {
      plans: core.normalizePlans(doc.plans),
      freeQuotaTotal: normalizeFreeQuota(doc.freeQuotaTotal),
      qrCodeUrl: String(doc.qrCodeUrl || '').trim(),
      contactText: String(doc.contactText || '').slice(0, 500),
      notice: String(doc.notice || '').slice(0, 500),
      enabled: doc.enabled !== false,
      updatedAt: iso(doc.updatedAt),
      updatedBy: doc.updatedBy || '',
    }
  } catch (err) {
    return {
      plans: core.DEFAULT_PLANS.map((p) => ({ ...p })),
      freeQuotaTotal: core.DEFAULT_FREE_QUOTA_TOTAL,
      qrCodeUrl: '',
      contactText: '',
      notice: '',
      enabled: true,
      updatedAt: null,
      updatedBy: '',
    }
  }
}

/** 保存计费配置（创建或整体覆盖主文档） */
async function writeConfig(cfg, operator) {
  const doc = await db.collection(CONFIG_COLLECTION).doc(CONFIG_ID)
  const payload = {
    plans: core.normalizePlans(cfg.plans),
    freeQuotaTotal: normalizeFreeQuota(cfg.freeQuotaTotal),
    qrCodeUrl: String(cfg.qrCodeUrl || '').trim(),
    contactText: String(cfg.contactText || '').slice(0, 500),
    notice: String(cfg.notice || '').slice(0, 500),
    enabled: cfg.enabled !== false,
    updatedAt: db.serverDate(),
    updatedBy: operator,
  }
  try {
    await doc.set({ data: payload })
  } catch (err) {
    // 文档不存在时 doc.set 在部分版本会报错，改用 add 兜底
    await db.collection(CONFIG_COLLECTION).add({ data: { _id: CONFIG_ID, ...payload } })
  }
  return payload
}

/** 查用户文档（按 openid） */
async function findUserByOpenid(openid) {
  if (!openid) return null
  const res = await db.collection(USERS_COLLECTION).where({ _openid: openid }).limit(1).get()
  return res.data[0] || null
}

/** 免费额度总数归一化：显式 0 保留，非法值回退默认 */
function normalizeFreeQuota(value) {
  const n = Math.floor(Number(value))
  if (Number.isFinite(n) && n >= 0) return n
  return core.DEFAULT_FREE_QUOTA_TOTAL
}

/** 安全读取单条文档（不存在返回 null，不抛错） */
async function getDocSafe(collectionName, docId) {
  try {
    const res = await db.collection(collectionName).doc(docId).get()
    return res.data || null
  } catch (err) {
    return null
  }
}

/** 分批读取管理统计所需数据，避免单次查询 100 条上限 */
async function getAllByQuery(collectionName, where = {}, orderField = '') {
  const result = []
  const batchSize = 100
  for (let offset = 0; offset < 5000; offset += batchSize) {
    let query = db.collection(collectionName).where(where)
    if (orderField) query = query.orderBy(orderField, 'desc')
    const res = await query.skip(offset).limit(batchSize).get()
    result.push(...res.data)
    if (res.data.length < batchSize) break
  }
  return result
}

/** 写一条会员操作日志（不阻断主流程） */
async function writeOpsLog(entry) {
  try {
    await db.collection(OPS_LOG_COLLECTION).add({
      data: {
        openid: String(entry.openid || ''),
        action: String(entry.action || ''),
        planId: String(entry.planId || ''),
        days: Number(entry.days) || 0,
        note: String(entry.note || '').slice(0, 200),
        operator: String(entry.operator || ''),
        createdAt: db.serverDate(),
      },
    })
  } catch (err) {
    // ignore
  }
}

/** 订单 -> 小程序端可展示字段（脱敏） */
function mapOrderForClient(order) {
  return {
    _id: order._id,
    orderNo: order.orderNo || '',
    planId: order.planId || '',
    planName: order.planName || '',
    amount: Number(order.amount) || 0,
    days: Number(order.days) || 0,
    phone: core.maskPhone(order.phone),
    remark: order.remark || '',
    status: order.status || 'pending',
    adminNote: order.adminNote || '',
    vipExpireAt: iso(order.vipExpireAt),
    createdAt: iso(order.createdAt),
    reviewedAt: iso(order.reviewedAt),
  }
}

/** 订单 -> 后台可展示字段（附用户信息） */
function mapOrderForAdmin(order, userMap) {
  const user = userMap[order._openid] || {}
  return {
    _id: order._id,
    orderNo: order.orderNo || '',
    openid: order._openid || '',
    userId: user._id || '',
    nickname: user.nickName || user.nickname || '微信用户',
    avatarUrl: user.avatarUrl || '',
    planId: order.planId || '',
    planName: order.planName || '',
    amount: Number(order.amount) || 0,
    days: Number(order.days) || 0,
    phone: order.phone || '',
    remark: order.remark || '',
    status: order.status || 'pending',
    adminNote: order.adminNote || '',
    vipExpireAt: iso(order.vipExpireAt),
    createdAt: iso(order.createdAt),
    reviewedAt: iso(order.reviewedAt),
  }
}

exports.main = async (event, context) => {
  const { action, data = {} } = event
  const { OPENID, UID } = cloud.getWXContext()
  // Web 端（浏览器 JS SDK）调用云函数时 getWXContext 拿不到 OPENID/UID，
  // 前端会附加 __adminUid；该值仍需通过白名单 / users 集合 role=admin 校验
  const callerId = OPENID || UID || String(event?.__adminUid || '')

  try {
    switch (action) {
      // ============ 小程序端：计费配置（套餐/收款码/说明）============
      case 'getConfig': {
        const cfg = await readConfig()
        return success({
          enabled: cfg.enabled,
          plans: cfg.plans,
          freeQuotaTotal: cfg.freeQuotaTotal,
          qrCodeUrl: cfg.qrCodeUrl,
          contactText: cfg.contactText,
          notice: cfg.notice,
        })
      }

      // ============ 后台管理：会员经营概览 ============
      case 'dashboard': {
        await assertAdmin(callerId)
        const [users, orders] = await Promise.all([
          getAllByQuery(USERS_COLLECTION),
          getAllByQuery(ORDERS_COLLECTION, { status: 'approved' }),
        ])
        const now = Date.now()
        const activeMembers = users.filter((user) => core.isVipActive(user, now)).length
        const expiredMembers = users.filter((user) => core.getMembershipStatus(user, now) === 'expired').length
        const expiring30 = users.filter((user) => {
          const status = core.getMembershipStatus(user, now)
          return status === 'expiring7' || status === 'expiring30'
        }).length
        const pending = await db.collection(ORDERS_COLLECTION).where({ status: 'pending' }).count()
        const revenue = orders.reduce((sum, order) => sum + core.formatAmount(order.amount), 0)
        return success({
          activeMembers,
          expiredMembers,
          expiring30,
          pendingOrders: pending.total,
          approvedOrders: orders.length,
          revenue: core.formatAmount(revenue),
        })
      }

      // ============ 小程序端：我的会员状态 ============
      case 'getMyStatus': {
        if (!callerId) return success({ needLogin: true, ...core.buildMembershipSummary(null) }, '未登录')
        const user = await findUserByOpenid(callerId)
        if (!user) {
          // 未绑定用户按默认免费额度展示
          return success({ needLogin: true, ...core.buildMembershipSummary({ freeQuotaTotal: core.DEFAULT_FREE_QUOTA_TOTAL, freeQuotaUsed: 0 }) }, '未绑定')
        }
        return success({
          needLogin: false,
          nickname: user.nickName || '微信用户',
          phone: core.maskPhone(user.phone),
          ...core.buildMembershipSummary(user),
        })
      }

      // ============ 小程序端：提交充值审核单 ============
      case 'submitOrder': {
        if (!callerId) return fail('请先登录后再提交充值审核')
        const user = await findUserByOpenid(callerId)
        if (!user) return fail('请先登录并绑定手机号后再提交充值审核')

        const cfg = await readConfig()
        if (!cfg.enabled) return fail('会员功能暂未开放，请稍后再试')

        const planId = String(data?.planId || '').trim()
        const plan = core.findPlan(cfg.plans, planId)
        if (!plan) return fail('请选择有效的会员套餐')

        const phone = core.normalizePhone(data?.phone) || core.normalizePhone(user.phone)
        const error = core.validateOrderInput({ planId, phone }, cfg.plans)
        if (error) return fail(error)

        // 防止重复提交：存在待审核单时不允许再提交
        const pending = await db.collection(ORDERS_COLLECTION)
          .where({ _openid: callerId, status: 'pending' })
          .count()
        if (pending.total > 0) return fail('您有一笔待审核的充值单，请等待处理后再提交')

        const doc = await db.collection(ORDERS_COLLECTION).add({
          data: {
            _openid: callerId,
            orderNo: core.buildOrderNo(),
            planId: plan.id,
            planName: plan.name,
            amount: plan.amount,
            days: plan.days,
            phone,
            remark: core.truncate(data?.remark, 200),
            status: 'pending',
            adminNote: '',
            vipExpireAt: null,
            reviewedAt: null,
            createdAt: db.serverDate(),
            updatedAt: db.serverDate(),
          },
        })
        const created = await db.collection(ORDERS_COLLECTION).doc(doc._id).get()
        return success(mapOrderForClient(created.data), '充值审核单已提交，请等待后台核对')
      }

      // ============ 小程序端：我的充值记录 ============
      case 'myOrders': {
        if (!callerId) return fail('请先登录')
        const res = await db.collection(ORDERS_COLLECTION)
          .where({ _openid: callerId })
          .orderBy('createdAt', 'desc')
          .limit(50)
          .get()
        return success({ list: res.data.map(mapOrderForClient) })
      }

      // ============ 后台管理：充值审核单列表 ============
      case 'orderList': {
        await assertAdmin(callerId)
        const { page, pageSize } = pageParam(data, 20, 100)
        const where = {}
        const status = String(data?.status || '').trim()
        if (status === 'pending' || status === 'approved' || status === 'rejected') where.status = status
        const keyword = String(data?.keyword || '').trim()
        if (keyword) {
          where._openid = _.exists(true)
          // 关键词在内存中过滤（手机号/备注/单号），保持分页简单
          const all = await db.collection(ORDERS_COLLECTION)
            .where(where)
            .orderBy('createdAt', 'desc')
            .limit(1000)
            .get()
          const kw = keyword.toLowerCase()
          const filtered = all.data.filter((o) =>
            String(o.orderNo || '').toLowerCase().includes(kw) ||
            String(o.phone || '').includes(keyword) ||
            String(o.planName || '').toLowerCase().includes(kw) ||
            String(o.remark || '').toLowerCase().includes(kw)
          )
          const start = (page - 1) * pageSize
          const pageRows = filtered.slice(start, start + pageSize)
          const userMap = await buildUserMap(pageRows.map((o) => o._openid))
          return success({
            list: pageRows.map((o) => mapOrderForAdmin(o, userMap)),
            total: filtered.length,
            page,
            pageSize,
          })
        }

        const countRes = await db.collection(ORDERS_COLLECTION).where(where).count()
        const listRes = await db.collection(ORDERS_COLLECTION)
          .where(where)
          .orderBy('createdAt', 'desc')
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .get()
        const userMap = await buildUserMap(listRes.data.map((o) => o._openid))
        return success({
          list: listRes.data.map((o) => mapOrderForAdmin(o, userMap)),
          total: countRes.total,
          page,
          pageSize,
        })
      }

      // ============ 后台管理：通过充值审核单（开通/顺延会员）============
      case 'orderApprove': {
        await assertAdmin(callerId)
        const orderId = String(data?.id || '').trim()
        if (!orderId) return fail('缺少充值单 ID')
        const order = await getDocSafe(ORDERS_COLLECTION, orderId)
        if (!order) return fail('充值单不存在')
        if (order.status !== 'pending') return fail('该充值单已处理，请勿重复操作')

        const user = await findUserByOpenid(order._openid)
        if (!user) return fail('该用户不存在或已注销，无法开通会员')

        const days = Math.max(1, Math.floor(Number(order.days) || 0))
        const newExpiry = core.computeVipExpiry(user.vipExpireAt, days)

        await db.collection(USERS_COLLECTION).doc(user._id).update({
          data: {
            isVip: true,
            vipExpireAt: newExpiry,
            membershipUpdatedAt: db.serverDate(),
          },
        })
        const adminNote = core.truncate(data?.adminNote, 200)
        await db.collection(ORDERS_COLLECTION).doc(orderId).update({
          data: {
            status: 'approved',
            reviewedAt: db.serverDate(),
            reviewer: callerId,
            adminNote,
            vipExpireAt: newExpiry,
            updatedAt: db.serverDate(),
          },
        })
        await writeOpsLog({
          openid: order._openid,
          action: 'orderApprove',
          planId: order.planId,
          days,
          note: `充值单 ${order.orderNo} 审核通过${adminNote ? '：' + adminNote : ''}`,
          operator: callerId,
        })
        return success({ vipExpireAt: iso(newExpiry) }, `已通过充值单，会员有效期至 ${iso(newExpiry).slice(0, 10)}`)
      }

      // ============ 后台管理：拒绝充值审核单 ============
      case 'orderReject': {
        await assertAdmin(callerId)
        const orderId = String(data?.id || '').trim()
        if (!orderId) return fail('缺少充值单 ID')
        const order = await getDocSafe(ORDERS_COLLECTION, orderId)
        if (!order) return fail('充值单不存在')
        if (order.status !== 'pending') return fail('该充值单已处理，请勿重复操作')

        const adminNote = core.truncate(data?.adminNote, 200)
        if (!adminNote.trim()) return fail('请填写拒绝原因')
        await db.collection(ORDERS_COLLECTION).doc(orderId).update({
          data: {
            status: 'rejected',
            reviewedAt: db.serverDate(),
            reviewer: callerId,
            adminNote,
            updatedAt: db.serverDate(),
          },
        })
        await writeOpsLog({
          openid: order._openid,
          action: 'orderReject',
          planId: order.planId,
          days: 0,
          note: `充值单 ${order.orderNo} 已拒绝${adminNote ? '：' + adminNote : ''}`,
          operator: callerId,
        })
        return success(null, '已拒绝该充值单')
      }

      // ============ 后台管理：会员用户列表 ============
      case 'userList': {
        await assertAdmin(callerId)
        const { page, pageSize } = pageParam(data, 20, 100)
        const keyword = String(data?.keyword || '').trim()
        const status = String(data?.status || '').trim()
        const isVipFilter = normalizeVipFilter(data)
        const expiryStatus = String(data?.expiryStatus || '').trim()
        const all = await getAllByQuery(USERS_COLLECTION, {}, 'createTime')
        const kw = keyword.toLowerCase()
        const filtered = all.filter((user) => {
          if (keyword && !(
            String(user.nickName || user.nickname || '').toLowerCase().includes(kw) ||
            String(user.phone || '').includes(keyword) ||
            String(user.studentNo || '').toLowerCase().includes(kw)
          )) return false
          if (status === 'normal' && user.status !== 'active') return false
          if (status === 'banned' && user.status !== 'banned') return false
          if (isVipFilter !== null && core.isVipActive(user) !== isVipFilter) return false
          if (expiryStatus === 'active' && !core.isVipActive(user)) return false
          if (['expired', 'expiring7', 'expiring30'].includes(expiryStatus) && core.getMembershipStatus(user) !== expiryStatus) return false
          return true
        })
        const start = (page - 1) * pageSize
        return success({
          list: filtered.slice(start, start + pageSize).map((u) => mapUserForAdmin(u)),
          total: filtered.length,
          page,
          pageSize,
        })
      }

      // ============ 后台管理：操作审计日志 ============
      case 'opsList': {
        await assertAdmin(callerId)
        const { page, pageSize } = pageParam(data, 20, 100)
        const keyword = String(data?.keyword || '').trim().toLowerCase()
        const actionFilter = String(data?.action || '').trim()
        const where = actionFilter ? { action: actionFilter } : {}
        const logs = await getAllByQuery(OPS_LOG_COLLECTION, where, 'createdAt')
        const userMap = await buildUserMap(logs.flatMap((log) => [log.openid, log.operator]))
        const rows = logs.map((log) => {
          const user = userMap[log.openid] || {}
          const operator = userMap[log.operator] || {}
          return {
            _id: log._id,
            openid: log.openid || '',
            nickname: user.nickName || user.nickname || '未知用户',
            avatarUrl: user.avatarUrl || '',
            action: log.action || '',
            planId: log.planId || '',
            days: Number(log.days) || 0,
            note: log.note || '',
            operator: log.operator || '',
            operatorName: operator.nickName || operator.nickname || log.operator || '系统',
            createdAt: iso(log.createdAt),
          }
        }).filter((row) => !keyword || [row.nickname, row.note, row.operatorName, row.planId]
          .some((value) => String(value || '').toLowerCase().includes(keyword)))
        const start = (page - 1) * pageSize
        return success({ list: rows.slice(start, start + pageSize), total: rows.length, page, pageSize })
      }

      // ============ 后台管理：手动开通/顺延/取消会员 ============
      case 'userSetVip': {
        await assertAdmin(callerId)
        const userId = String(data?.userId || '').trim()
        if (!userId) return fail('缺少用户 ID')
        const user = await getDocSafe(USERS_COLLECTION, userId)
        if (!user) return fail('用户不存在')

        const action = String(data?.action || '').trim()
        if (!['grant', 'extend', 'revoke'].includes(action)) return fail('操作类型不合法')

        const cfg = await readConfig()
        let days = 0
        const planId = String(data?.planId || '').trim()
        if (planId) {
          const plan = core.findPlan(cfg.plans, planId)
          if (!plan) return fail('套餐不存在')
          days = plan.days
        } else {
          days = Math.floor(Number(data?.days) || 0)
        }

        let patch = { membershipUpdatedAt: db.serverDate() }
        if (action === 'revoke') {
          patch.isVip = false
          patch.vipExpireAt = null
        } else {
          if (days <= 0) return fail('请选择套餐或填写有效天数')
          const newExpiry = core.computeVipExpiry(action === 'extend' ? user.vipExpireAt : null, days)
          patch.isVip = true
          patch.vipExpireAt = newExpiry
        }
        await db.collection(USERS_COLLECTION).doc(userId).update({ data: patch })
        await writeOpsLog({
          openid: user._openid,
          action,
          planId,
          days,
          note: core.truncate(data?.note, 200),
          operator: callerId,
        })
        const refreshed = await db.collection(USERS_COLLECTION).doc(userId).get()
        return success(mapUserForAdmin(refreshed.data), action === 'revoke' ? '已取消会员' : '会员已更新')
      }

      // ============ 后台管理：重置免费查询额度 ============
      case 'userResetQuota': {
        await assertAdmin(callerId)
        const userId = String(data?.userId || '').trim()
        if (!userId) return fail('缺少用户 ID')
        const user = await getDocSafe(USERS_COLLECTION, userId)
        if (!user) return fail('用户不存在')
        const used = Math.max(0, Math.floor(Number(data?.used) || 0))
        await db.collection(USERS_COLLECTION).doc(userId).update({
          data: { freeQuotaUsed: used, membershipUpdatedAt: db.serverDate() },
        })
        await writeOpsLog({
          openid: user._openid,
          action: 'resetQuota',
          planId: '',
          days: 0,
          note: `免费查询额度已重置为 ${used}`,
          operator: callerId,
        })
        const refreshed = await db.collection(USERS_COLLECTION).doc(userId).get()
        return success(mapUserForAdmin(refreshed.data), '免费额度已重置')
      }

      // ============ 后台管理：保存计费配置 ============
      case 'configSave': {
        await assertAdmin(callerId)
        const planError = core.validatePlans(data?.plans)
        if (planError) return fail(planError)
        if (!core.isValidQrCodeUrl(data?.qrCodeUrl)) return fail('收款码地址仅支持 https:// 或 cloud://')
        const cfg = await writeConfig(
          {
            plans: data?.plans,
            freeQuotaTotal: data?.freeQuotaTotal,
            qrCodeUrl: data?.qrCodeUrl,
            contactText: data?.contactText,
            notice: data?.notice,
            enabled: data?.enabled,
          },
          callerId
        )
        return success(
          {
            plans: cfg.plans,
            freeQuotaTotal: cfg.freeQuotaTotal,
            qrCodeUrl: cfg.qrCodeUrl,
            contactText: cfg.contactText,
            notice: cfg.notice,
            enabled: cfg.enabled,
          },
          '计费配置已保存'
        )
      }

      default:
        return fail(`未知的 action: ${action}`)
    }
  } catch (err) {
    console.error('[membership] 云函数错误:', err)
    return fail(err.message || '服务器错误')
  }
}

// ---------- 内部辅助（定义在 exports.main 之后以便提升）----------

/** 批量拉取 openid -> 用户文档 映射 */
async function buildUserMap(openids) {
  const ids = Array.from(new Set((openids || []).filter(Boolean)))
  if (!ids.length) return {}
  const map = {}
  // 分批查询，避免 in 条件超长
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    const res = await db.collection(USERS_COLLECTION).where({ _openid: _.in(chunk) }).limit(100).get()
    res.data.forEach((u) => { map[u._openid] = u })
  }
  return map
}

/** 用户文档 -> 后台会员列表字段 */
function mapUserForAdmin(u) {
  return {
    _id: u._id,
    openid: u._openid || '',
    nickname: u.nickName || u.nickname || '微信用户',
    avatarUrl: u.avatarUrl || '',
    phone: u.phone || '',
    phoneVerified: !!(u && u.phoneVerified),
    standardAddress: String(u && u.standardAddress || '').trim(),
    college: u.college || '',
    studentNo: u.studentNo || '',
    status: u.status || 'active',
    role: u.role || '',
    isVip: core.isVipActive(u),
    membershipStatus: core.getMembershipStatus(u),
    vipExpireAt: iso(u.vipExpireAt),
    freeQuotaTotal: Math.max(0, Math.floor(Number(u.freeQuotaTotal) || core.DEFAULT_FREE_QUOTA_TOTAL)),
    freeQuotaUsed: Math.max(0, Math.floor(Number(u.freeQuotaUsed) || 0)),
    createTime: iso(u.createTime),
    lastLoginTime: iso(u.lastLoginTime),
  }
}

/** 解析“仅看会员/非会员”过滤，返回 true/false/null */
function normalizeVipFilter(data) {
  const value = String(data?.isVip || '').trim()
  if (value === 'true' || value === '1' || value === 'yes') return true
  if (value === 'false' || value === '0' || value === 'no') return false
  return null
}
