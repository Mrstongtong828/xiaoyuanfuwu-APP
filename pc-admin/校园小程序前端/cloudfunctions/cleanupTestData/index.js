const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

function fmt(value) {
  if (!value) return ''
  const t = value && value.$date ? new Date(value.$date) : new Date(value)
  if (isNaN(t.getTime())) return String(value || '')
  const p = (n) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`
}

async function listCollection(name, limit = 50) {
  try {
    const res = await db.collection(name).limit(limit).get()
    return res.data.map((d) => ({
      _id: d._id,
      _openid: d._openid || '',
      title: d.title || d.nickName || d.fileName || d.orderNo || '',
      status: d.status || '',
      phone: d.phone || '',
      createTime: fmt(d.createTime),
    }))
  } catch (e) {
    return { error: e.message }
  }
}

async function clearCollection(name) {
  let removed = 0
  for (let i = 0; i < 100; i++) {
    const res = await db.collection(name).limit(100).get()
    if (!res.data.length) break
    const ids = res.data.map((d) => d._id)
    await db.collection(name).where({ _id: _.in(ids) }).remove()
    removed += ids.length
    if (ids.length < 100) break
  }
  return removed
}

exports.main = async (event) => {
  const action = event.action || 'list'
  try {
    if (action === 'list') {
      const names = ['banners', 'notices', 'secondhand', 'errand', 'print_orders', 'users', 'pickup', 'pickup_code_rules', 'user_pickup_favorites', 'pickup_audit_log', 'pickupCleanLogs', 'cainiao_config']
      const out = {}
      for (const name of names) {
        const docs = await listCollection(name, 50)
        out[name] = Array.isArray(docs) ? { count: docs.length, sample: docs } : docs
      }
      return { success: true, data: out }
    }

    if (action === 'clean') {
      const cleaned = {}
      // 演示数据集合：全部清空（后台各模块后续从云函数/后台真实录入）
      for (const name of ['banners', 'notices', 'secondhand', 'errand', 'print_orders']) {
        cleaned[name] = await clearCollection(name)
      }
      // users：仅删除明显测试账号（_openid 以 mock 开头），真实微信用户保留
      let mockUsers = 0
      for (let i = 0; i < 100; i++) {
        const res = await db.collection('users').where({ _openid: db.RegExp({ regexp: '^mock', options: 'i' }) }).limit(100).get()
        if (!res.data.length) break
        const ids = res.data.map((d) => d._id)
        await db.collection('users').where({ _id: _.in(ids) }).remove()
        mockUsers += ids.length
        if (ids.length < 100) break
      }
      cleaned.mockUsers = mockUsers
      return { success: true, data: cleaned }
    }

    return { success: false, message: '未知 action' }
  } catch (err) {
    return { success: false, message: err.message }
  }
}