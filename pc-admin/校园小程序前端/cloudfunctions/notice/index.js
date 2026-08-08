// cloudfunctions/notice/index.js
const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const COLLECTION = 'notices'

exports.main = async (event, context) => {
  const { action, data } = event
  const { OPENID } = cloud.getWXContext()

  try {
    switch (action) {
      case 'list': {
        const { type = '', status = 'active', page = 1, pageSize = 20 } = data || {}
        let where = {}
        if (status) where.status = status
        if (type) where.type = type

        const countRes = await db.collection(COLLECTION).where(where).count()
        const total = countRes.total
        const skip = (page - 1) * pageSize
        const listRes = await db.collection(COLLECTION).where(where)
          .orderBy('createTime', 'desc')
          .skip(skip).limit(pageSize).get()
        return success({ list: listRes.data, total })
      }

      case 'detail': {
        const { id } = data
        const res = await db.collection(COLLECTION).doc(id).get()
        return success(res.data)
      }

      case 'create': {
        const { title, content, type = 'notice', level = 'info', status = 'active' } = data
        const res = await db.collection(COLLECTION).add({
          data: {
            _openid: OPENID,
            title, content, type, level, status,
            createTime: db.serverDate(),
            updateTime: db.serverDate()
          }
        })
        return success({ _id: res._id }, '创建成功')
      }

      case 'update': {
        const { id, ...updateData } = data
        updateData.updateTime = db.serverDate()
        await db.collection(COLLECTION).doc(id).update({ data: updateData })
        return success(null, '更新成功')
      }

      case 'remove': {
        const { id } = data
        await db.collection(COLLECTION).doc(id).remove()
        return success(null, '删除成功')
      }

      default:
        return fail(`未知的 action: ${action}`)
    }
  } catch (err) {
    console.error('[notice] 错误:', err)
    return fail(err.message || '服务器错误')
  }
}
