// utils/cloud.js
// 微信小程序云开发工具封装
// 文档: https://tdesign.tencent.com/miniprogram/overview

/**
 * 调用云函数（统一封装）
 * @param {string} name - 云函数名称
 * @param {object} data - 传给云函数的参数
 * @returns {Promise<object>} 云函数返回的 result
 */
function callFunction(name, data = {}) {
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name,
      data,
      success: (res) => {
        if (res.result && res.result.success) {
          resolve(res.result)
        } else {
          reject(new Error(res.result?.message || '云函数调用失败'))
        }
      },
      fail: (err) => {
        console.error(`[Cloud] 调用云函数 ${name} 失败:`, err)
        reject(new Error(`云函数调用失败: ${err.errMsg}`))
      }
    })
  })
}

/**
 * 获取数据库实例
 * @returns {wx.cloud.Database}
 */
function getDatabase() {
  return wx.cloud.database()
}

/**
 * 获取集合引用
 * @param {string} name - 集合名称
 * @returns {wx.cloud.Collection}
 */
function collection(name) {
  return wx.cloud.database().collection(name)
}

/**
 * 分页查询集合数据
 * @param {string} collectionName - 集合名称
 * @param {object} options - { where, orderBy, page, pageSize, skip, limit }
 * @returns {Promise<{list: Array, total: number}>}
 */
async function queryPage(collectionName, options = {}) {
  const { where = {}, orderBy = {}, page = 1, pageSize = 10 } = options
  const db = wx.cloud.database()
  const col = db.collection(collectionName)

  // 先查总数
  const countRes = await col.where(where).count()
  const total = countRes.total

  // 构建查询
  let query = col.where(where)

  // 排序
  const keys = Object.keys(orderBy)
  if (keys.length > 0) {
    query = query.orderBy(keys[0], orderBy[keys[0]] === -1 ? 'desc' : 'asc')
  }

  // 分页
  const skip = (page - 1) * pageSize
  query = query.skip(skip).limit(pageSize)

  const res = await query.get()
  return { list: res.data, total }
}

/**
 * 插入单条数据
 * @param {string} collectionName
 * @param {object} data
 * @returns {Promise<{_id: string}>}
 */
async function addDoc(collectionName, data) {
  const db = wx.cloud.database()
  const col = db.collection(collectionName)
  const res = await col.add({ data })
  return { _id: res._id }
}

/**
 * 更新数据
 * @param {string} collectionName
 * @param {string} docId
 * @param {object} data
 */
async function updateDoc(collectionName, docId, data) {
  const db = wx.cloud.database()
  const col = db.collection(collectionName)
  await col.doc(docId).update({ data })
}

/**
 * 删除数据
 * @param {string} collectionName
 * @param {string} docId
 */
async function removeDoc(collectionName, docId) {
  const db = wx.cloud.database()
  const col = db.collection(collectionName)
  await col.doc(docId).remove()
}

/**
 * 根据 ID 获取单条记录
 * @param {string} collectionName
 * @param {string} docId
 */
async function getDoc(collectionName, docId) {
  const db = wx.cloud.database()
  const col = db.collection(collectionName)
  const res = await col.doc(docId).get()
  return res.data
}

/**
 * 上传文件到云存储
 * @param {string} cloudPath - 云端路径，如 'avatars/xxx.jpg'
 * @param {string} filePath - 本地文件路径
 * @returns {Promise<{fileID: string, url: string}>}
 */
function uploadFile(cloudPath, filePath) {
  return new Promise((resolve, reject) => {
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success: (res) => resolve(res),
      fail: (err) => reject(err)
    })
  })
}

/**
 * 批量下载云存储文件
 * @param {string[]} fileIDs
 * @returns {Promise<string[]>} 临时文件路径列表
 */
function downloadFiles(fileIDs) {
  return Promise.all(fileIDs.map(fileID =>
    new Promise((resolve, reject) => {
      wx.cloud.downloadFile({
        fileID,
        success: (res) => resolve(res.tempFilePath),
        fail: reject
      })
    })
  ))
}

module.exports = {
  callFunction,
  getDatabase,
  collection,
  queryPage,
  addDoc,
  updateDoc,
  removeDoc,
  getDoc,
  uploadFile,
  downloadFiles
}
