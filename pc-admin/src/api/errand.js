import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

// 云数据库状态 <-> 后台页面状态
const STATUS_TO_UI = { pending: 'pending', accepted: 'doing', delivering: 'doing', completed: 'done', cancelled: 'cancelled' }
const STATUS_TO_CLOUD = { pending: 'pending', doing: 'doing', done: 'completed', cancelled: 'cancelled' }

function formatTime(value) {
  if (!value) return ''
  const t = value && value.$date ? new Date(value.$date) : new Date(value)
  if (isNaN(t.getTime())) return String(value || '')
  const pad = (n) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`
}

function mapRow(row) {
  return {
    id: row._id,
    orderNo: row.orderNo || String(row._id || '').slice(-8),
    type: row.type || '',
    fromAddress: row.from || row.fromAddress || '',
    toAddress: row.to || row.toAddress || '',
    fee: row.price ?? row.fee ?? 0,
    publisher: row.publisher || row.contact || '',
    runner: row.runnerName || row.runner || '',
    status: STATUS_TO_UI[row.status] || row.status || 'pending',
    remark: row.description || row.remark || '',
    createTime: formatTime(row.createTime),
  }
}

// 分页查询跑腿订单
export async function getErrandPage(params = {}) {
  if (isCloudMode()) {
    const { page = 1, pageSize = 10, status = '' } = params
    // “进行中”对应云函数默认的 pending/accepted/delivering；“全部”合并所有状态
    let statuses
    if (!status) statuses = ['pending', 'accepted', 'delivering', 'completed', 'cancelled']
    else if (status === 'doing') statuses = ['pending', 'accepted', 'delivering']
    else statuses = [STATUS_TO_CLOUD[status] || status]

    const merged = []
    for (const st of statuses) {
      const res = await callCloudFunction('errand', {
        action: 'list',
        data: { page: 1, pageSize: 500, status: st },
      })
      if (!res.success) throw new Error(res.message)
      merged.push(...res.data.list)
    }
    merged.sort((a, b) => new Date(b.createTime || 0) - new Date(a.createTime || 0))
    const start = (page - 1) * pageSize
    return { success: true, data: { list: merged.slice(start, start + pageSize).map(mapRow), total: merged.length }, msg: 'ok' }
  }

  return request({ url: '/errand/page', method: 'get', params })
}

// 新增跑腿订单
export async function addErrand(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('errand', {
      action: 'create',
      data: {
        type: data.type,
        description: data.remark || '',
        from: data.fromAddress,
        to: data.toAddress,
        price: data.fee ?? 0,
        deadline: data.deadline || '',
        contact: data.publisher || '',
      },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/errand', method: 'post', data })
}

// 更新跑腿订单
export async function updateErrand(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('errand', {
      action: 'update',
      data: {
        id: data.id,
        type: data.type,
        description: data.remark || data.description || '',
        from: data.fromAddress,
        to: data.toAddress,
        price: data.fee,
        contact: data.publisher,
        status: STATUS_TO_CLOUD[data.status] || data.status,
      },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/errand', method: 'put', data })
}

// 更新跑腿订单状态
export async function updateErrandStatus(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('errand', {
      action: 'update',
      data: { id: data.id, status: STATUS_TO_CLOUD[data.status] || data.status },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/errand/status', method: 'put', data })
}

// 删除跑腿订单
export async function deleteErrand(params) {
  if (isCloudMode()) {
    const res = await callCloudFunction('errand', { action: 'remove', data: { id: params.id } })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/errand', method: 'delete', params })
}