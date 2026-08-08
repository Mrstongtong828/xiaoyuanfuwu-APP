// cloudfunctions/print/index.js
const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const COLLECTION = 'print_orders'

exports.main = async (event, context) => {
  const { action, data } = event
  const { OPENID } = cloud.getWXContext()

  try {
    switch (action) {
      case 'list': {
        const { page = 1, pageSize = 20, status = '' } = data || {}
        let where = {}
        if (status) where.status = status
        else where.status = _.in(['pending', 'printing'])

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
        const { fileName, fileSize, colorType, paperSize, copies, price } = data
        const orderNo = 'PRINT' + Date.now() + Math.floor(Math.random() * 1000)
        const res = await db.collection(COLLECTION).add({
          data: {
            _openid: OPENID,
            orderNo,
            fileName, fileSize, colorType, paperSize, copies, price,
            status: 'pending',
            createTime: db.serverDate(),
            updateTime: db.serverDate()
          }
        })
        return success({ _id: res._id, orderNo }, '下单成功')
      }

      case 'accept': {
        const { id } = data
        await db.collection(COLLECTION).doc(id).update({
          data: { status: 'printing', updateTime: db.serverDate() }
        })
        return success(null, '开始打印')
      }

      case 'complete': {
        const { id } = data
        await db.collection(COLLECTION).doc(id).update({
          data: { status: 'completed', completeTime: db.serverDate(), updateTime: db.serverDate() }
        })
        return success(null, '打印完成')
      }

      case 'cancel': {
        const { id } = data
        await db.collection(COLLECTION).doc(id).update({
          data: { status: 'cancelled', updateTime: db.serverDate() }
        })
        return success(null, '已取消')
      }

      default:
        return fail(`未知的 action: ${action}`)
    }
  } catch (err) {
    console.error('[print] 错误:', err)
    return fail(err.message || '服务器错误')
  }
}
