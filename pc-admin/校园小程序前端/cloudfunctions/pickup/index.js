// cloudfunctions/pickup/index.js
// 取件码查询云函数
// 业务方案：
//   1) 菜鸟驿站导出 Excel（手机号、姓名、取件码），批量导入云数据库（原方案，保留）。
//   2) 菜鸟驿站开放平台 taobao.cainiao.station.package.query 实时查询（新方案）：
//      驿站主账号授权后，按手机尾号/运单号实时查取件码，本地缓存优先，未命中/过期自动回源。
// 用户输入手机尾号后 4 位，系统匹配 phoneSuffix 字段，返回多条结果（姓名脱敏）。

const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { success, fail } = require('./response')
const cainiao = require('./cainiao')
const addressMatch = require('./addressMatch')
const { partitionExistingWaybills } = require('./batch-import-core.cjs')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const COLLECTION = 'pickup'
const CLEAN_LOG_COLLECTION = 'pickupCleanLogs'
const USERS_COLLECTION = 'users'
const FAVORITES_COLLECTION = 'user_pickup_favorites'
const RULES_COLLECTION = 'pickup_code_rules'
const AUDIT_COLLECTION = 'pickup_audit_log'
const SYNC_DEVICE_COLLECTION = 'pickup_sync_devices'
const STATION_NAME = String(process.env.STATION_NAME || '校园驿站').trim()
const FREE_QUOTA_DEFAULT_TOTAL = Number(process.env.MEMBERSHIP_FREE_QUOTA_TOTAL || 10) || 10
const QUERY_WINDOW_MS = 60 * 1000
const QUERY_LIMIT = 30
const queryWindows = new Map()

function getSyncMasterKey() {
  const value = String(process.env.PICKUP_SYNC_MASTER_KEY || '')
  if (value.length < 32) throw new Error('同步设备主密钥未配置')
  return value
}

function deriveDeviceSecret(deviceId, keyVersion = 1) {
  return crypto
    .createHmac('sha256', getSyncMasterKey())
    .update(`device:v${keyVersion}:${deviceId}`, 'utf8')
    .digest('base64url')
}

function hashDeviceSecret(secret) {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex')
}

function normalizeDeviceName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 60)
}

function maskName(name) {
  const value = String(name || '').trim()
  if (!value) return '**'
  if (value.length === 1) return `${value}*`
  if (value.length === 2) return `${value[0]}*`
  return `${value[0]}*${value.slice(-1)}`
}

// 只返回小程序真正需要的字段，避免手机号等敏感字段下发到客户端
function maskPickupRow(row) {
  const { _id, recipientName, pickupCode, expressCompany, lockerLocation, createTime } = row
  return {
    _id,
    recipientName: maskName(recipientName),
    pickupCode,
    expressCompany: expressCompany || '快递包裹',
    lockerLocation: lockerLocation || '待分配柜位',
    createTime,
    mailNo: row.mailNo || '',
    source: row.source || 'import',
    matchReason: row.matchReason || '',
  }
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizePresaleDownstream(value) {
  if (value === true || value === false) return value
  if (value === 1) return true
  if (value === 0) return false
  const text = String(value ?? '').trim().toLowerCase().replace(/\s/g, '')
  if (['是', '有', '已下沉', '下沉', 'true', 'yes', 'y', '1'].includes(text)) return true
  if (['否', '无', '未下沉', '非下沉', 'false', 'no', 'n', '0'].includes(text)) return false
  return null
}

function getAdminAllowlist() {
  return String(process.env.PICKUP_ADMIN_IDS || process.env.PICKUP_ADMIN_OPENIDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

// ---------- 会员免费额度（半自动计费） ----------
// 免费额度：新用户绑定后由 login 云函数初始化 freeQuotaTotal/freeQuotaUsed，
// 本函数在查询入口按用户扣减。绑定用户额度用尽后需开通会员；未绑定用户与管理员不受限。
const QUOTA_EXCEEDED_CODE = 4031

async function findUserByOpenid(openid) {
  if (!openid) return null
  try {
    const res = await db.collection(USERS_COLLECTION).where({ _openid: openid }).limit(1).get()
    return res.data[0] || null
  } catch (err) {
    return null
  }
}

async function getMembershipSummary(user, now = Date.now()) {
  const isVip = !!(
    user &&
    user.isVip === true &&
    user.vipExpireAt &&
    new Date(user.vipExpireAt).getTime() > now
  )
  const total = Math.max(0, Math.floor(Number(user && user.freeQuotaTotal) || FREE_QUOTA_DEFAULT_TOTAL))
  const used = Math.max(0, Math.floor(Number(user && user.freeQuotaUsed) || 0))
  return {
    isVip,
    vipExpireAt: isVip ? user.vipExpireAt : null,
    freeQuotaTotal: total,
    freeQuotaUsed: used,
    freeQuotaRemaining: Math.max(0, total - used),
  }
}

// 查询入口校验：返回 { ok, code?, membership? }
async function assertQueryAllowed(openid) {
  if (!openid || getAdminAllowlist().includes(openid)) {
    return { ok: true, membership: null }
  }
  const user = await findUserByOpenid(openid)
  if (!user) return { ok: true, membership: null }
  if (user.role === 'admin') {
    return { ok: true, membership: await getMembershipSummary(user) }
  }
  const summary = await getMembershipSummary(user)
  if (summary.isVip) return { ok: true, membership: summary }
  if (summary.freeQuotaRemaining > 0) {
    // 原子扣减一次（字段缺失时按 0 处理）
    try {
      await db.collection(USERS_COLLECTION)
        .where({ _openid: openid })
        .update({ data: { freeQuotaUsed: _.inc(1) } })
      summary.freeQuotaUsed += 1
      summary.freeQuotaRemaining -= 1
    } catch (err) {
      // 扣减失败不阻断查询
    }
    return { ok: true, membership: summary }
  }
  return { ok: false, code: QUOTA_EXCEEDED_CODE, membership: summary }
}

// ---------- 双重匹配门控（防他人同尾号乱查） ----------
// 管理员放行全部；普通用户仅返回与本人「手机号（已短信验证）/ 标准地址」匹配的包裹，
// 未绑定用户不下发任何取件码，返回 needBinding 提示先绑定身份。
async function applyIdentityFilter(rows, callerId) {
  if (!rows || !rows.length) return { list: rows || [], needBinding: false, matchMode: 'empty' }
  const user = await findUserByOpenid(callerId)
  if (getAdminAllowlist().includes(callerId) || (user && user.role === 'admin')) {
    return { list: rows, needBinding: false, matchMode: 'admin' }
  }
  const binding = addressMatch.buildBindingSummary(user)
  if (!binding.bound) {
    return { list: [], needBinding: true, matchMode: 'none' }
  }
  const matched = []
  for (const row of rows) {
    const result = addressMatch.matchPackageToUser(row, user)
    if (result.matched) matched.push({ ...row, matchReason: result.reason })
  }
  return {
    list: matched,
    needBinding: false,
    matchMode: matched.length ? 'matched' : 'none',
    matchedCount: matched.length,
  }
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
  if (!uidResult.data.length) throw new Error('当前账号没有取件数据管理权限')
}

function consumeQueryToken(openid, clientIp = '') {
  const key = `${openid || 'anonymous'}:${clientIp || 'unknown'}`
  const now = Date.now()
  const previous = queryWindows.get(key)
  if (!previous || now - previous.startedAt >= QUERY_WINDOW_MS) {
    queryWindows.set(key, { startedAt: now, count: 1 })
    return true
  }
  if (previous.count >= QUERY_LIMIT) return false
  previous.count += 1
  return true
}

// ---------- 取件码规则引擎 v1 ----------
// 规则来源：后台 pickup_code_rules 集合（管理员配置）。表达式 shelf+tail = 货架号 + 运单号后4位
async function getActivePickupRule() {
  try {
    const res = await db.collection(RULES_COLLECTION)
      .where({ enabled: true })
      .orderBy('version', 'desc')
      .limit(1)
      .get()
    return res.data[0] || null
  } catch (err) {
    return null
  }
}

function derivePickupCode(shelfNo, tail, rule) {
  const shelf = String(shelfNo || '').trim()
  const suffix = String(tail || '').trim()
  if (!shelf || !/^\d{4}$/.test(suffix)) return { pickupCode: '', ruleId: '', ruleName: '' }
  return {
    pickupCode: `${shelf}${suffix}`,
    ruleId: rule && rule.ruleId ? rule.ruleId : 'default',
    ruleName: rule && rule.name ? rule.name : '货架号+尾号',
  }
}

// 统一结果行：字段裁剪 + 姓名脱敏 + 必出取件码（官方原值 > 规则推导，来源标注）
function buildQueryRow(row, suffix, rule) {
  let pickupCode = String(row.pickupCode || '').trim()
  let source = row.source || 'import'
  let ruleId = ''
  let ruleName = ''
  const shelf = String(row.shelfNo || row.lockerLocation || '').trim()
  if (!pickupCode && shelf) {
    const derived = derivePickupCode(shelf, suffix, rule)
    if (derived.pickupCode) {
      pickupCode = derived.pickupCode
      source = 'rule'
      ruleId = derived.ruleId
      ruleName = derived.ruleName
    }
  }
  return {
    _id: row._id,
    recipientName: maskName(row.recipientName),
    pickupCode,
    shelfNo: shelf,
    mailNoSuffix: suffix,
    expressCompany: row.expressCompany || '快递包裹',
    lockerLocation: row.lockerLocation || '待分配柜位',
    stationName: STATION_NAME,
    source,
    ruleId,
    ruleName,
    matchReason: row.matchReason || '',
    createTime: row.createTime,
  }
}

// 查询审计（失败不阻塞查询）
async function writeAuditLog(entry) {
  try {
    await db.collection(AUDIT_COLLECTION).add({
      data: {
        openid: String(entry.openid || ''),
        input: String(entry.input || '').slice(0, 40),
        inputType: entry.inputType || 'suffix',
        source: entry.source || '',
        resultCount: Number(entry.resultCount) || 0,
        durationMs: Number(entry.durationMs) || 0,
        errorCode: String(entry.errorCode || ''),
        createdAt: db.serverDate(),
      },
    })
  } catch (err) {
    // ignore
  }
}

exports.main = async (event, context) => {
  const { action, data } = event
  const { OPENID, UID } = cloud.getWXContext()
  // Web 端（浏览器 JS SDK）调用云函数时 getWXContext 拿不到 OPENID/UID，
  // 前端会附加 __adminUid；该值仍需通过下方白名单 / users 集合 role=admin 校验
  const callerId = OPENID || UID || String(event?.__adminUid || '')

  try {
    switch (action) {
      // ============ 小程序端：按手机尾号查询（本地优先，菜鸟实时兜底）============
      case 'queryByPhoneSuffix': {
        const phoneSuffix = String(data?.phoneSuffix || '').trim()
        if (!/^\d{4}$/.test(phoneSuffix)) {
          return fail('请输入手机号后 4 位')
        }
        if (!consumeQueryToken(callerId, context?.CLIENTIP)) {
          return fail('查询过于频繁，请稍后再试', 429)
        }
        const quota = await assertQueryAllowed(callerId)
        if (!quota.ok) {
          return fail('免费查询次数已用完，请开通会员继续查询', QUOTA_EXCEEDED_CODE)
        }

        const cfg = await cainiao.getConfig(db)
        const result = await cainiao.searchPackages(db, cfg, { phoneSuffix })
        const filtered = await applyIdentityFilter(result.list, callerId)
        return success({
          list: filtered.list.map(maskPickupRow),
          total: filtered.list.length,
          source: result.source,
          error: result.error || '',
          needBinding: filtered.needBinding,
          matchMode: filtered.matchMode,
          ...(filtered.matchMode === 'matched' ? { matchedCount: filtered.matchedCount } : {}),
          ...(quota.membership ? { membership: quota.membership } : {}),
        })
      }

      // ============ 小程序端：按运单号后 4 位查询 ============
      case 'queryByMailNoSuffix': {
        const mailNoSuffix = String(data?.mailNoSuffix || '').trim()
        if (!/^\d{4}$/.test(mailNoSuffix)) {
          return fail('请输入运单号后 4 位')
        }
        if (!consumeQueryToken(callerId, context?.CLIENTIP)) {
          return fail('查询过于频繁，请稍后再试', 429)
        }
        const quota = await assertQueryAllowed(callerId)
        if (!quota.ok) {
          return fail('免费查询次数已用完，请开通会员继续查询', QUOTA_EXCEEDED_CODE)
        }
        // 优先命中 mailNoSuffix 字段；兼容旧数据再叠加 mailNo 后缀正则
        const where = _.and([
          { status: 'pending' },
          _.or([
            { mailNoSuffix },
            { mailNo: db.RegExp({ regexp: `${escapeRegex(mailNoSuffix)}$`, options: 'i' }) }
          ])
        ])
        const startedAt = Date.now()
        const rule = await getActivePickupRule()
        const res = await db.collection(COLLECTION)
          .where(where)
          .orderBy('createTime', 'desc')
          .limit(20)
          .get()
        const filtered = await applyIdentityFilter(res.data, callerId)
        const list = filtered.list.map((row) => {
          const suffix = row.mailNoSuffix || (row.mailNo ? String(row.mailNo).slice(-4) : '')
          return buildQueryRow(row, suffix, rule)
        })
        writeAuditLog({
          openid: callerId,
          input: mailNoSuffix,
          inputType: 'suffix',
          source: 'local',
          resultCount: list.length,
          durationMs: Date.now() - startedAt,
        })
        return success({
          list,
          total: list.length,
          source: 'local',
          stationName: STATION_NAME,
          needBinding: filtered.needBinding,
          matchMode: filtered.matchMode,
          ...(filtered.matchMode === 'matched' ? { matchedCount: filtered.matchedCount } : {}),
          ...(quota.membership ? { membership: quota.membership } : {}),
        })
      }

      // ============ 菜鸟：实时查询（按手机尾号或运单号，小程序/后台通用）============
      case 'cainiaoQuery': {
        const phoneSuffix = String(data?.phoneSuffix || '').trim()
        const mailNo = String(data?.mailNo || '').trim()
        if (!phoneSuffix && !mailNo) return fail('请提供手机号后 4 位或运单号')
        if (phoneSuffix && !/^\d{4}$/.test(phoneSuffix)) return fail('手机号后 4 位格式不正确')
        if (mailNo && !/^[A-Za-z0-9-]{6,40}$/.test(mailNo)) return fail('运单号格式不正确')
        if (!consumeQueryToken(callerId, context?.CLIENTIP)) {
          return fail('查询过于频繁，请稍后再试', 429)
        }
        const quota = await assertQueryAllowed(callerId)
        if (!quota.ok) {
          return fail('免费查询次数已用完，请开通会员继续查询', QUOTA_EXCEEDED_CODE)
        }

        const startedAt = Date.now()
        const rule = await getActivePickupRule()
        const cfg = await cainiao.getConfig(db)
        const result = await cainiao.searchPackages(db, cfg, { phoneSuffix, mailNo })
        const configured = cfg.source !== 'none' && cfg.enabled
        const filtered = await applyIdentityFilter(result.list, callerId)
        const list = filtered.list.map((row) => {
          const suffix = row.mailNoSuffix || (phoneSuffix ? phoneSuffix : String(mailNo || '').slice(-4))
          return buildQueryRow(row, suffix, rule)
        })
        writeAuditLog({
          openid: callerId,
          input: mailNo || phoneSuffix,
          inputType: mailNo ? 'mailNo' : 'suffix',
          source: result.source,
          resultCount: list.length,
          durationMs: Date.now() - startedAt,
        })
        return success(
          {
            list,
            total: list.length,
            source: result.source,
            error: result.error || '',
            configured,
            stationName: STATION_NAME,
            needBinding: filtered.needBinding,
            matchMode: filtered.matchMode,
            ...(filtered.matchMode === 'matched' ? { matchedCount: filtered.matchedCount } : {}),
            ...(quota.membership ? { membership: quota.membership } : {}),
          },
          result.source === 'local' && !result.list.length && !configured
            ? '未配置菜鸟对接，且本地无匹配数据'
            : '查询成功'
        )
      }

      // ============ 小程序端：收藏包裹 ============
      case 'favoriteAdd': {
        if (!callerId) return fail('请先登录后再收藏')
        const { id, mailNo, expressCompany, pickupCode, shelfNo, maskedName, stationName } = data || {}
        // 支持按查询结果 _id 反查云端记录，客户端无需下发完整运单号
        let record = null
        if (id) {
          try {
            const docRes = await db.collection(COLLECTION).doc(id).get()
            record = docRes.data || null
          } catch (err) { record = null }
        }
        const normalizedMailNo = String(mailNo || (record && record.mailNo) || '').trim().toUpperCase()
        if (!normalizedMailNo) return fail('缺少运单号')
        const favoriteCompany = String(expressCompany || (record && record.expressCompany) || '').trim()
        const favoriteCode = String(pickupCode || (record && record.pickupCode) || '').trim()
        const favoriteShelf = String(shelfNo || (record && (record.shelfNo || record.lockerLocation)) || '').trim()
        const favoriteName = String(maskedName || (record && maskName(record.recipientName)) || '').trim()
        const dup = await db.collection(FAVORITES_COLLECTION).where({ openid: callerId, mailNo: normalizedMailNo }).limit(1).get()
        if (dup.data.length) return success({ id: dup.data[0]._id }, '已在我的收藏中')

        const retentionDays = Number(process.env.FAVORITES_RETENTION_DAYS || 30)
        const retentionUntil = new Date(Date.now() + retentionDays * 24 * 3600 * 1000)
        const doc = await db.collection(FAVORITES_COLLECTION).add({
          data: {
            openid: callerId,
            pickupId: String(id || '').trim(),
            mailNo: normalizedMailNo,
            stationName: String(stationName || STATION_NAME).trim(),
            expressCompany: favoriteCompany,
            pickupCode: favoriteCode,
            shelfNo: favoriteShelf,
            maskedName: favoriteName,
            status: 'pending',
            pickedAt: null,
            createdAt: db.serverDate(),
            updateTime: db.serverDate(),
            retentionUntil,
          },
        })
        return success({ id: doc._id }, '收藏成功')
      }

      // ============ 小程序端：收藏列表（待取/已取，本人可见） ============
      case 'favoriteList': {
        if (!callerId) return fail('请先登录')
        const status = String(data?.status || '').trim()
        // 清理本人过期的已取记录（保留期到期）
        try {
          await db.collection(FAVORITES_COLLECTION)
            .where({ openid: callerId, status: 'picked', retentionUntil: _.lt(new Date()) })
            .remove()
        } catch (err) { /* ignore */ }

        const where = { openid: callerId }
        if (status === 'pending' || status === 'picked') where.status = status
        const countRes = await db.collection(FAVORITES_COLLECTION).where(where).count()
        const listRes = await db.collection(FAVORITES_COLLECTION)
          .where(where)
          .orderBy('status', 'asc')
          .orderBy('createdAt', 'desc')
          .limit(100)
          .get()
        return success({ list: listRes.data, total: countRes.total })
      }

      // ============ 小程序端：标记已取 / 恢复待取（本人可撤销） ============
      case 'favoriteSetStatus': {
        if (!callerId) return fail('请先登录')
        const { id, status } = data || {}
        if (!id) return fail('缺少收藏记录 ID')
        if (status !== 'picked' && status !== 'pending') return fail('状态不合法')
        const res = await db.collection(FAVORITES_COLLECTION).where({ _id: id, openid: callerId }).limit(1).get()
        if (!res.data.length) return fail('收藏记录不存在或无权操作')
        const patch = { status, updateTime: db.serverDate() }
        if (status === 'picked') patch.pickedAt = db.serverDate()
        else patch.pickedAt = null
        await db.collection(FAVORITES_COLLECTION).doc(id).update({ data: patch })
        return success(null, status === 'picked' ? '已标记取件' : '已恢复待取')
      }

      // ============ 后台管理：取件码规则列表 ============
      case 'rulesList': {
        await assertAdmin(callerId)
        const res = await db.collection(RULES_COLLECTION)
          .orderBy('updatedAt', 'desc')
          .limit(50)
          .get()
        return success({ list: res.data })
      }

      // ============ 后台管理：保存取件码规则 ============
      case 'rulesSave': {
        await assertAdmin(callerId)
        const { id, name, expression, enabled } = data || {}
        const ruleName = String(name || '').trim()
        const expr = String(expression || '').trim()
        if (!ruleName) return fail('请填写规则名称')
        if (expr !== 'shelf+tail') return fail('目前仅支持规则表达式：货架号+尾号')
        const now = db.serverDate()
        if (id) {
          const res = await db.collection(RULES_COLLECTION).where({ _id: id }).limit(1).get()
          if (!res.data.length) return fail('规则不存在')
          await db.collection(RULES_COLLECTION).doc(id).update({
            data: { name: ruleName, expression: expr, enabled: enabled !== false, updatedAt: now, updatedBy: callerId },
          })
        } else {
          const version = Math.floor(Date.now() / 1000)
          await db.collection(RULES_COLLECTION).add({
            data: {
              ruleId: `rule_${version}`,
              name: ruleName,
              expression: expr,
              enabled: enabled !== false,
              version,
              updatedAt: now,
              updatedBy: callerId,
            },
          })
        }
        return success(null, '规则已保存')
      }

      // ============ 后台管理：查询审计日志 ============
      case 'auditList': {
        await assertAdmin(callerId)
        const rawPage = Number(data?.page)
        const rawPageSize = Number(data?.pageSize)
        const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1
        const pageSize = Number.isFinite(rawPageSize) ? Math.min(100, Math.max(1, Math.floor(rawPageSize))) : 20
        const countRes = await db.collection(AUDIT_COLLECTION).where({}).count()
        const listRes = await db.collection(AUDIT_COLLECTION)
          .where({})
          .orderBy('createdAt', 'desc')
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .get()
        return success({ list: listRes.data, total: countRes.total })
      }

      // ============ 后台管理：无人值守同步设备 ============
      case 'syncDeviceCreate': {
        await assertAdmin(callerId)
        const name = normalizeDeviceName(data?.name)
        if (!name) return fail('请填写设备名称')
        const deviceId = `psd_${crypto.randomBytes(12).toString('hex')}`
        const keyVersion = 1
        const deviceSecret = deriveDeviceSecret(deviceId, keyVersion)
        await db.collection(SYNC_DEVICE_COLLECTION).doc(deviceId).set({
          data: {
            name,
            secretHash: hashDeviceSecret(deviceSecret),
            keyVersion,
            status: 'active',
            createdBy: callerId,
            createdAt: db.serverDate(),
            updatedAt: db.serverDate(),
            revokedAt: null,
            lastSeenAt: null,
            lastRun: {},
          },
        })
        return success({ deviceId, deviceSecret, name }, '同步设备已创建')
      }

      case 'syncDeviceList': {
        await assertAdmin(callerId)
        const res = await db.collection(SYNC_DEVICE_COLLECTION)
          .orderBy('createdAt', 'desc')
          .limit(50)
          .get()
        const list = res.data.map((device) => ({
          deviceId: device._id,
          name: device.name || '',
          status: device.status || 'revoked',
          keyVersion: Number(device.keyVersion) || 1,
          createdBy: device.createdBy || '',
          createdAt: device.createdAt || null,
          revokedAt: device.revokedAt || null,
          lastSeenAt: device.lastSeenAt || null,
          lastRun: device.lastRun || null,
        }))
        return success({ list })
      }

      case 'syncDeviceRevoke': {
        await assertAdmin(callerId)
        const deviceId = String(data?.deviceId || '').trim()
        if (!/^psd_[a-f0-9]{24}$/.test(deviceId)) return fail('设备 ID 不合法')
        const existing = await db.collection(SYNC_DEVICE_COLLECTION).doc(deviceId).get()
        if (!existing.data) return fail('同步设备不存在')
        await db.collection(SYNC_DEVICE_COLLECTION).doc(deviceId).update({
          data: {
            status: 'revoked',
            revokedAt: db.serverDate(),
            updatedAt: db.serverDate(),
          },
        })
        return success(null, '同步设备已撤销')
      }

      // ============ 后台管理：读取菜鸟配置（脱敏返回）============
      case 'cainiaoConfig': {
        await assertAdmin(callerId)
        const cfg = await cainiao.getConfig(db)
        const configured = cfg.source !== 'none' && cfg.enabled
        return success({
          configured,
          source: cfg.source,
          enabled: configured,
          appKey: cfg.appKey ? cainiao.maskSecret(cfg.appKey) : '',
          session: cfg.session ? cainiao.maskSecret(cfg.session) : '',
          stationId: cfg.stationId || '',
          cacheTtlMs: cainiao.getCacheTtlMs(),
        })
      }

      // ============ 后台管理：保存菜鸟配置 ============
      case 'cainiaoSaveConfig': {
        await assertAdmin(callerId)
        const { appKey, appSecret, session, stationId, enabled } = data || {}
        // 已保存的配置中，留空字段视为保持不变
        const prev = (await cainiao.readDbConfig(db)) || {}
        const normalized = {
          appKey: String(appKey || '').trim() || String(prev.appKey || '').trim(),
          appSecret: String(appSecret || '').trim() || String(prev.appSecret || '').trim(),
          session: String(session || '').trim() || String(prev.session || '').trim(),
          stationId: String(stationId || '').trim() || String(prev.stationId || '').trim(),
          enabled: enabled !== false,
        }
        if (normalized.enabled) {
          if (!normalized.appKey || !normalized.appSecret || !normalized.session || !normalized.stationId) {
            return fail('启用菜鸟对接时，AppKey、AppSecret、授权 Token、驿站 ID 均为必填')
          }
          if (!/^\d{1,20}$/.test(normalized.stationId)) return fail('驿站 ID 必须为数字')
          if (normalized.session.length < 8) return fail('授权 Token 长度异常，请检查是否完整复制')
        }
        await cainiao.saveConfig(db, normalized, callerId)
        return success(
          {
            configured: normalized.enabled,
            appKey: cainiao.maskSecret(normalized.appKey),
            session: cainiao.maskSecret(normalized.session),
            stationId: normalized.stationId,
          },
          normalized.enabled ? '菜鸟配置已保存并启用' : '菜鸟配置已保存（未启用）'
        )
      }

      // ============ 后台管理：测试菜鸟连接 ============
      case 'cainiaoTest': {
        await assertAdmin(callerId)
        const cfg = await cainiao.getConfig(db)
        if (cfg.source === 'none' || !cfg.enabled) return fail('请先保存并启用菜鸟配置')
        const result = await cainiao.testConnection(db, cfg)
        return success(result)
      }

      // ============ 后台管理：手动清理菜鸟过期缓存 ============
      case 'cainiaoCleanCache': {
        await assertAdmin(callerId)
        const result = await cainiao.cleanExpiredCache(db)
        return success(result, `已清理 ${result.removedTotal} 条过期菜鸟缓存记录`)
      }

      // ============ 后台管理：清理记录（监控）============
      case 'cainiaoCleanLogs': {
        await assertAdmin(callerId)
        const rawPage = Number(data?.page)
        const rawPageSize = Number(data?.pageSize)
        const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1
        const pageSize = Number.isFinite(rawPageSize) ? Math.min(50, Math.max(1, Math.floor(rawPageSize))) : 10
        const countRes = await db.collection(CLEAN_LOG_COLLECTION).count()
        const listRes = await db.collection(CLEAN_LOG_COLLECTION)
          .orderBy('createTime', 'desc')
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .get()
        return success({ list: listRes.data, total: countRes.total })
      }

      // ============ 后台管理：测试订阅消息通知 ============
      case 'cainiaoNotifyTest': {
        await assertAdmin(callerId)
        const result = await cainiao.sendCleanNotify(cloud, {
          title: '取件码缓存清理测试',
          removedTotal: 0,
          time: '测试',
        })
        return success(result, result.skipped ? result.message : '测试通知已发送，请查收微信服务通知')
      }

      // ============ 后台管理：确认取件 ============
      case 'pickup': {
        await assertAdmin(callerId)
        const { id } = data
        const docRes = await db.collection(COLLECTION).doc(id).get()
        const record = docRes.data
        if (!record) return fail('取件码不存在')
        if (record.status === 'picked') return fail('该包裹已被取走')

        await db.collection(COLLECTION).doc(id).update({
          data: {
            status: 'picked',
            pickupTime: db.serverDate(),
            pickupUser: callerId,
            updateTime: db.serverDate()
          }
        })
        return success(null, '取件成功')
      }

      // ============ 后台管理：手动新增单条取件记录 ============
      case 'create': {
        await assertAdmin(callerId)
        const record = data || {}
        const normalized = {
          phone: String(record.phone || '').trim().replace(/\.0$/, '').replace(/\D/g, ''),
          recipientName: String(record.recipientName || '').trim(),
          pickupCode: String(record.pickupCode || '').trim(),
          mailNo: String(record.mailNo || '').trim().toUpperCase(),
          shelfNo: String(record.shelfNo || '').trim(),
          expressCompany: String(record.expressCompany || '').trim(),
          packageStatus: String(record.packageStatus || '').trim(),
          inboundTime: String(record.inboundTime || '').trim(),
          isPresaleDownstream: normalizePresaleDownstream(record.isPresaleDownstream)
        }
        const hasPhone = /^\d{7,15}$/.test(normalized.phone)
        const hasMailNo = /^[A-Za-z0-9-]{6,40}$/.test(normalized.mailNo)
        if (!normalized.pickupCode) return fail('请填写取件码')
        if (!hasPhone && !hasMailNo) return fail('运单号或手机号至少填写一项')

        if (normalized.mailNo) {
          const dup = await db.collection(COLLECTION).where({ mailNo: normalized.mailNo }).limit(1).get()
          if (dup.data.length) return fail(`运单号 ${normalized.mailNo} 已存在，请勿重复录入`)
        }

        const doc = await db.collection(COLLECTION).add({
          data: {
            phone: normalized.phone,
            phoneSuffix: normalized.phone ? normalized.phone.slice(-4) : '',
            recipientName: normalized.recipientName,
            pickupCode: normalized.pickupCode,
            mailNo: normalized.mailNo,
            mailNoSuffix: normalized.mailNo ? normalized.mailNo.slice(-4) : '',
            shelfNo: normalized.shelfNo,
            expressCompany: normalized.expressCompany,
            packageStatus: normalized.packageStatus,
            inboundTime: normalized.inboundTime,
            isPresaleDownstream: normalized.isPresaleDownstream,
            status: 'pending',
            pickupTime: null,
            batchId: 'MANUAL',
            source: 'import',
            importedBy: callerId,
            createTime: db.serverDate(),
            updateTime: db.serverDate()
          }
        })
        return success({ id: doc._id, batchId: 'MANUAL' }, '新增成功')
      }

      // ============ 后台管理：分页列表 ============
      case 'list': {
        await assertAdmin(callerId)
        const rawPage = Number(data?.page)
        const rawPageSize = Number(data?.pageSize)
        const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1
        const pageSize = Number.isFinite(rawPageSize) ? Math.min(100, Math.max(1, Math.floor(rawPageSize))) : 20
        const keyword = String(data?.keyword || '').trim().slice(0, 50)
        const status = String(data?.status || '').trim()
        const batchId = String(data?.batchId || '').trim().slice(0, 100)
        let where = {}
        if (status) where.status = status
        if (batchId) where.batchId = batchId
        if (keyword) {
          where = _.or([
            { recipientName: db.RegExp({ regexp: escapeRegex(keyword), options: 'i' }) },
            { phone: db.RegExp({ regexp: escapeRegex(keyword), options: 'i' }) },
            { pickupCode: db.RegExp({ regexp: escapeRegex(keyword), options: 'i' }) },
            { mailNo: db.RegExp({ regexp: escapeRegex(keyword), options: 'i' }) }
          ])
          if (status) where = _.and([where, { status }])
          if (batchId) where = _.and([where, { batchId }])
        }

        const countRes = await db.collection(COLLECTION).where(where).count()
        const total = countRes.total
        const skip = (page - 1) * pageSize
        const listRes = await db.collection(COLLECTION).where(where)
          .orderBy('createTime', 'desc')
          .skip(skip).limit(pageSize).get()

        return success({ list: listRes.data, total })
      }

      // ============ 后台管理：批量导入（从 Excel 解析后的数组）============
      case 'batchImport': {
        await assertAdmin(callerId)
        const { records, batchId } = data || {}
        if (!Array.isArray(records) || records.length === 0) {
          return fail('导入数据不能为空')
        }
        if (records.length > 500) return fail('单次最多导入 500 条记录')

        let normalizedRecords = records.map((record) => ({
          phone: String(record?.phone || '').trim().replace(/\.0$/, '').replace(/\D/g, ''),
          recipientName: String(record?.recipientName || record?.name || '').trim(),
          pickupCode: String(record?.pickupCode || record?.code || '').trim(),
          mailNo: String(record?.mailNo || record?.waybillNo || '').trim().toUpperCase(),
          shelfNo: String(record?.shelfNo || '').trim(),
          expressCompany: String(record?.expressCompany || record?.company || '').trim(),
          packageStatus: String(record?.packageStatus || '').trim(),
          inboundTime: String(record?.inboundTime || '').trim(),
          isPresaleDownstream: normalizePresaleDownstream(record?.isPresaleDownstream),
          status: record?.status === 'picked' ? 'picked' : 'pending',
          pickupTime: String(record?.pickupTime || '').trim()
        }))
        const invalidIndex = normalizedRecords.findIndex((record) => {
          const hasPhone = /^\d{7,15}$/.test(record.phone)
          const hasMailNo = /^[A-Za-z0-9-]{6,40}$/.test(record.mailNo)
          return !record.pickupCode || (!hasPhone && !hasMailNo)
        })
        if (invalidIndex !== -1) return fail(`第 ${invalidIndex + 1} 条记录无效，请检查运单号/手机号和取件码`)

        // 云数据库单次最多插入 20 条，分批处理
        const BATCH_SIZE = 20
        const actualBatchId = batchId || `BATCH_${Date.now()}`
        let insertedCount = 0
        let updatedCount = 0
        let skippedCount = 0

        // 按运单号去重（与库内已有记录）：同一运单号重复导入时跳过，避免每周导表产生重复记录
        // 文件内完全相同运单号的重复已由前端解析器（parsePickupImportMatrix）按原始运单号去重
        const mailNoRecords = normalizedRecords.filter((r) => r.mailNo)
        if (mailNoRecords.length) {
          const existingDocuments = []
          for (let i = 0; i < mailNoRecords.length; i += 100) {
            const chunk = mailNoRecords.slice(i, i + 100).map((r) => r.mailNo)
            const res = await db.collection(COLLECTION)
              .where({ mailNo: _.in(chunk) })
              .field({ _id: true, mailNo: true, phone: true, recipientName: true })
              .limit(100)
              .get()
            existingDocuments.push(...res.data)
          }
          const partitioned = partitionExistingWaybills(normalizedRecords, existingDocuments)
          skippedCount += partitioned.skippedCount
          normalizedRecords = partitioned.newRecords
          for (let i = 0; i < partitioned.updates.length; i += BATCH_SIZE) {
            const updates = partitioned.updates.slice(i, i + BATCH_SIZE)
            await Promise.all(updates.map((update) => db.collection(COLLECTION).doc(update.id).update({
              data: { ...update.data, importedBy: callerId, updateTime: db.serverDate() }
            })))
            updatedCount += updates.length
          }
        }

        for (let i = 0; i < normalizedRecords.length; i += BATCH_SIZE) {
          const batch = normalizedRecords.slice(i, i + BATCH_SIZE)
          const docs = batch.map((r) => ({
            phone: r.phone,
            phoneSuffix: r.phone ? r.phone.slice(-4) : '',
            recipientName: r.recipientName,
            pickupCode: r.pickupCode,
            mailNo: r.mailNo,
            mailNoSuffix: r.mailNo ? r.mailNo.slice(-4) : '',
            shelfNo: r.shelfNo,
            expressCompany: r.expressCompany,
            packageStatus: r.packageStatus,
            inboundTime: r.inboundTime,
            isPresaleDownstream: r.isPresaleDownstream,
            status: r.status,
            pickupTime: r.pickupTime || null,
            batchId: actualBatchId,
            importedBy: callerId,
            createTime: db.serverDate(),
            updateTime: db.serverDate()
          }))
          await Promise.all(docs.map((doc) => db.collection(COLLECTION).add({ data: doc })))
          insertedCount += docs.length
        }

        const importMessage = `成功导入 ${insertedCount} 条，补全 ${updatedCount} 条，跳过重复 ${skippedCount} 条`
        return success({ insertedCount, updatedCount, skippedCount, batchId: actualBatchId }, importMessage)
      }

      // ============ 后台管理：清空批次数据 ============
      case 'clearBatch': {
        await assertAdmin(callerId)
        const { batchId } = data
        if (!batchId) return fail('请指定批次 ID')
        const res = await db.collection(COLLECTION).where({ batchId }).remove()
        return success({ deleted: res.stats.removed }, `已清除 ${res.stats.removed} 条记录`)
      }

      // ============ 后台管理：删除单条 ============
      case 'remove': {
        await assertAdmin(callerId)
        const { id } = data
        if (!id) return fail('缺少记录 ID')
        await db.collection(COLLECTION).doc(id).remove()
        return success(null, '删除成功')
      }
      // ============ 后台管理：批量删除 ============
      case 'batchRemove': {
        await assertAdmin(callerId)
        const ids = Array.isArray(data?.ids)
          ? data.ids.map((value) => String(value).trim()).filter(Boolean)
          : []
        if (ids.length === 0) return fail('请选择要删除的记录')
        if (ids.length > 200) return fail('单次最多删除 200 条')
        const res = await db.collection(COLLECTION).where({ _id: _.in(ids) }).remove()
        return success({ deleted: res.stats.removed }, `已删除 ${res.stats.removed} 条记录`)
      }
      // ============ 后台管理：批量清空多个批次 ============
      case 'batchClearBatches': {
        await assertAdmin(callerId)
        const batchIds = Array.isArray(data?.batchIds)
          ? data.batchIds.map((value) => String(value).trim()).filter(Boolean)
          : []
        if (batchIds.length === 0) return fail('请选择要清空的批次')
        if (batchIds.length > 100) return fail('单次最多清空 100 个批次')
        const res = await db.collection(COLLECTION).where({ batchId: _.in(batchIds) }).remove()
        return success(
          { deleted: res.stats.removed, batchCount: batchIds.length },
          `已清空 ${batchIds.length} 个批次，共删除 ${res.stats.removed} 条记录`
        )
      }

      // ============ 后台管理：获取批次列表 ============
      case 'batchList': {
        await assertAdmin(callerId)
        // 聚合查询所有 batchId 及其数量
        const $ = db.command.aggregate
        const res = await db.collection(COLLECTION)
          .aggregate()
          .group({
            _id: '$batchId',
            count: $.sum(1),
            pendingCount: $.sum($.cond({ if: $.eq(['$status', 'pending']), then: 1, else: 0 })),
            pickedCount: $.sum($.cond({ if: $.eq(['$status', 'picked']), then: 1, else: 0 })),
            latestTime: $.max('$createTime')
          })
          .sort({ latestTime: -1 })
          .end()

        return success({ list: res.list })
      }


      // ============ 后台管理：运营数据概览（真实聚合统计）============
      case 'stats': {
        await assertAdmin(callerId)
        // 上海时区当天 00:00 对应的 Date（serverDate 以 UTC 存储）
        function shanghaiMidnight(dayOffset = 0) {
          const now = new Date()
          const utc8 = new Date(now.getTime() + 8 * 3600 * 1000)
          const dayStart = new Date(Date.UTC(utc8.getUTCFullYear(), utc8.getUTCMonth(), utc8.getUTCDate()) + dayOffset * 24 * 3600 * 1000)
          return new Date(dayStart.getTime() - 8 * 3600 * 1000)
        }
        function shanghaiDateKey(t) {
          const d = new Date(new Date(t).getTime() + 8 * 3600 * 1000)
          return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
        }

        const todayStart = shanghaiMidnight()
        const sevenDaysAgo = shanghaiMidnight(-6)

        async function safeCount(collectionName, where = {}) {
          try {
            const res = await db.collection(collectionName).where(where).count()
            return res.total || 0
          } catch (err) {
            return 0
          }
        }

        async function dailyTrend(collectionName) {
          try {
            const byDay = {}
            const PAGE = 1000
            let skip = 0
            // 云数据库单次 get 上限 1000 条，分页拉取避免趋势被截断
            for (let round = 0; round < 20; round++) {
              const res = await db.collection(collectionName)
                .where({ createTime: _.gte(sevenDaysAgo) })
                .field({ createTime: true })
                .skip(skip)
                .limit(PAGE)
                .get()
              res.data.forEach((doc) => {
                const raw = doc.createTime
                const t = raw && raw.$date ? new Date(raw.$date) : new Date(raw)
                if (isNaN(t.getTime())) return
                const key = shanghaiDateKey(t)
                byDay[key] = (byDay[key] || 0) + 1
              })
              if (res.data.length < PAGE) break
              skip += res.data.length
            }
            const dates = []
            const counts = []
            for (let i = 0; i < 7; i++) {
              const d = new Date(shanghaiMidnight(-6 + i).getTime() + 8 * 3600 * 1000)
              const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
              dates.push(`${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`)
              counts.push(byDay[key] || 0)
            }
            return { dates, counts }
          } catch (err) {
            return { dates: [], counts: [] }
          }
        }

        const [pickupTotal, pickupPending, pickupToday, userTotal, userToday, secondhandTotal, secondhandOn, secondhandToday, errandTotal, errandActive, errandToday, printTotal, printActive, printToday] = await Promise.all([
          safeCount(COLLECTION),
          safeCount(COLLECTION, { status: 'pending' }),
          safeCount(COLLECTION, { createTime: _.gte(todayStart) }),
          safeCount(USERS_COLLECTION),
          safeCount(USERS_COLLECTION, { lastLoginTime: _.gte(todayStart) }),
          safeCount('secondhand'),
          safeCount('secondhand', { status: 'on' }),
          safeCount('secondhand', { createTime: _.gte(todayStart) }),
          safeCount('errand'),
          safeCount('errand', { status: _.in(['pending', 'accepted', 'delivering']) }),
          safeCount('errand', { createTime: _.gte(todayStart) }),
          safeCount('print_orders'),
          safeCount('print_orders', { status: _.in(['pending', 'printing']) }),
          safeCount('print_orders', { createTime: _.gte(todayStart) }),
        ])

        const [pickupTrend, secondhandTrend, errandTrend, printTrend] = await Promise.all([
          dailyTrend(COLLECTION),
          dailyTrend('secondhand'),
          dailyTrend('errand'),
          dailyTrend('print_orders'),
        ])

        return success({
          cards: {
            todayOrders: pickupToday + secondhandToday + errandToday + printToday,
            activeUsers: userTotal,
            secondhandVolume: secondhandOn,
            errandOrders: errandActive,
            pickupTotal,
            pendingPickup: pickupPending,
            pickupToday,
            userToday,
          },
          trends: {
            dates: pickupTrend.dates,
            pickup: pickupTrend.counts,
            secondhand: secondhandTrend.counts,
            errand: errandTrend.counts,
            print: printTrend.counts,
          },
          categoryRatio: [
            { name: '取件查询', value: pickupTotal },
            { name: '二手交易', value: secondhandTotal },
            { name: '跑腿代办', value: errandTotal },
            { name: '打印服务', value: printTotal },
          ],
        }, '统计完成')
      }

      // ============ 多驿站抓取：集合初始化 ============
      case 'setupFetchCollections': {
        await assertAdmin(callerId)
        const results = []

        // 1. 创建 stations 集合（如果不存在）
        try {
          await db.createCollection('stations')
          results.push({ collection: 'stations', status: 'created' })
        } catch (err) {
          if (err.message.includes('already exists')) {
            results.push({ collection: 'stations', status: 'exists' })
          } else {
            results.push({ collection: 'stations', status: 'error', message: err.message })
          }
        }

        // 2. 创建 station_credentials 集合（如果不存在）
        try {
          await db.createCollection('station_credentials')
          results.push({ collection: 'station_credentials', status: 'created' })
        } catch (err) {
          if (err.message.includes('already exists')) {
            results.push({ collection: 'station_credentials', status: 'exists' })
          } else {
            results.push({ collection: 'station_credentials', status: 'error', message: err.message })
          }
        }

        // 3. 创建 fetch_logs 集合（如果不存在）
        try {
          await db.createCollection('fetch_logs')
          results.push({ collection: 'fetch_logs', status: 'created' })
        } catch (err) {
          if (err.message.includes('already exists')) {
            results.push({ collection: 'fetch_logs', status: 'exists' })
          } else {
            results.push({ collection: 'fetch_logs', status: 'error', message: err.message })
          }
        }

        // 4. 提示：需要在 CloudBase 控制台手动创建索引
        const indexHints = [
          'stations: 唯一索引 stationId',
          'station_credentials: 唯一索引 stationId，普通索引 isValid+status',
          'fetch_logs: 普通索引 stationId+createdAt',
        ]

        return success({
          collections: results,
          indexHints,
          message: '集合初始化完成，请在 CloudBase 控制台手动创建索引',
        })
      }

      // ============ 多驿站抓取：查询入口 ============
      case 'fetchQuery': {
        const { phoneSuffix, stationId } = data

        // 1. 参数校验
        if (!phoneSuffix || !/^\d{4}$/.test(phoneSuffix)) {
          return fail('请输入手机号后 4 位')
        }

        // 2. 本地缓存优先（fetch_proxy 写入的数据）
        const cached = await db.collection(COLLECTION)
          .where({
            phoneSuffix,
            source: 'fetch',
            status: 'pending',
            fetchExpireAt: _.gt(new Date()),
          })
          .orderBy('createTime', 'desc')
          .limit(20)
          .get()

        if (cached.data.length > 0) {
          return success({
            list: cached.data,
            source: 'cache',
            message: '从缓存读取成功',
          })
        }

        // 3. 委托 fetch_proxy 执行抓取
        // TODO: 需要先部署 fetch_proxy 云函数
        try {
          const fetchResult = await cloud.callFunction({
            name: 'fetch_proxy',
            data: { stationId, phoneSuffix },
          })

          if (fetchResult.errMsg !== 'cloud.callFunction:ok') {
            return fail('抓取服务暂时不可用')
          }

          return success({
            list: fetchResult.result.data || [],
            source: 'fetch',
            message: fetchResult.result.message || '抓取成功',
          })
        } catch (err) {
          console.error('[pickup] fetch_proxy 调用失败:', err)
          return fail('抓取服务调用失败，请稍后重试')
        }
      }

      default:
        return fail(`未知的 action: ${action}`)
    }
  } catch (err) {
    console.error('[pickup] 错误:', err)
    return fail(err.message || '服务器错误')
  }
}


