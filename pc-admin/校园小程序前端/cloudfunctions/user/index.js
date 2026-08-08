// cloudfunctions/user/index.js
const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const COLLECTION = 'users'

exports.main = async (event, context) => {
  const { action, data } = event
  const { OPENID } = cloud.getWXContext()

  try {
    switch (action) {
      case 'getUserInfo': {
        const res = await db.collection(COLLECTION).where({ _openid: OPENID }).get()
        return success(res.data[0] || null)
      }

      case 'updateProfile': {
        const userRes = await db.collection(COLLECTION).where({ _openid: OPENID }).get()
        if (userRes.data.length === 0) return fail('用户不存在')
        const { nickName, avatarUrl, phone, college, standardAddress } = data
        const patch = { nickName, avatarUrl, phone, college, updateTime: db.serverDate() }
        if (typeof standardAddress === 'string') patch.standardAddress = standardAddress.slice(0, 60)
        await db.collection(COLLECTION).doc(userRes.data[0]._id).update({ data: patch })
        return success(null, '更新成功')
      }

      case 'list': {
        const { page = 1, pageSize = 20, keyword = '', status = '' } = data || {}
        let where = {}
        if (keyword) where = _.or([
          { nickName: db.RegExp({ regexp: keyword, options: 'i' }) },
          { phone: db.RegExp({ regexp: keyword, options: 'i' }) }
        ])
        if (status) where.status = status

        const countRes = await db.collection(COLLECTION).where(where).count()
        const total = countRes.total
        const skip = (page - 1) * pageSize
        const listRes = await db.collection(COLLECTION).where(where)
          .orderBy('createTime', 'desc')
          .skip(skip).limit(pageSize).get()

        return success({ list: listRes.data, total })
      }

      case 'updateStatus': {
        const { id, status } = data
        const res = await db.collection(COLLECTION).where({ id }).update({
          data: { status, updateTime: db.serverDate() }
        })
        return success({ updated: res.stats.updated })
      }

      case 'delete': {
        const { id } = data
        const res = await db.collection(COLLECTION).where({ id }).remove()
        return success({ deleted: res.stats.removed })
      }

      default:
        return fail(`未知的 action: ${action}`)
    }
  } catch (err) {
    console.error('[user] 云函数错误:', err)
    return fail(err.message || '服务器错误')
  }
}
