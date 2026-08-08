// cloudfunctions/secondhand/index.js
const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const COLLECTION = 'secondhand'

exports.main = async (event, context) => {
  const { action, data } = event
  const { OPENID } = cloud.getWXContext()

  try {
    switch (action) {
      case 'list': {
        const { page = 1, pageSize = 20, keyword = '', category = '', status = 'on' } = data || {}
        let where = { status }
        if (keyword) where.title = db.RegExp({ regexp: keyword, options: 'i' })
        if (category) where.category = category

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

      case 'publish': {
        const { title, description, price, category, images, condition } = data
        const res = await db.collection(COLLECTION).add({
          data: {
            _openid: OPENID,
            title, description, price, category, images, condition,
            status: 'on',
            createTime: db.serverDate(),
            updateTime: db.serverDate()
          }
        })
        return success({ _id: res._id }, '发布成功')
      }

      case 'update': {
        const { id, ...updateData } = data
        updateData.updateTime = db.serverDate()
        await db.collection(COLLECTION).doc(id).update({ data: updateData })
        return success(null, '更新成功')
      }

      case 'offline': {
        const { id } = data
        await db.collection(COLLECTION).doc(id).update({
          data: { status: 'offline', updateTime: db.serverDate() }
        })
        return success(null, '已下架')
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
    console.error('[secondhand] 错误:', err)
    return fail(err.message || '服务器错误')
  }
}
