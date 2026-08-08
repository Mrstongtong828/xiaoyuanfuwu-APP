import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

// 云数据库状态 <-> 后台页面状态
const STATUS_TO_UI = { pending: 'pending', printing: 'printing', completed: 'done', cancelled: 'cancelled' }
const STATUS_TO_CLOUD = { pending: 'pending', printing: 'printing', done: 'completed', cancelled: 'cancelled' }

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
    orderNo: row.orderNo || '',
    fileName: row.fileName || '',
    spec: row.colorType === 'color' ? 'color' : 'bw',
    side: row.paperSize === 'double' ? 'double' : 'single',
    copies: row.copies ?? 1,
    pages: row.pages ?? 0,
    amount: row.price ?? row.amount ?? 0,
    status: STATUS_TO_UI[row.status] || row.status || 'pending',
    user: row.user || row._openid || '',
    orderTime: formatTime(row.createTime),
  }
}

// 分页查询打印订单
export async function getPrintPage(params = {}) {
  if (isCloudMode()) {
    const { page = 1, pageSize = 10, status = '' } = params
    const statuses = status ? [STATUS_TO_CLOUD[status] || status] : ['pending', 'printing', 'completed', 'cancelled']
    const merged = []
    for (const st of statuses) {
      const res = await callCloudFunction('print', {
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

  return request({ url: '/print/page', method: 'get', params })
}

// 更新打印订单状态
export async function updatePrintStatus(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('print', {
      action: 'update',
      data: { id: data.id, status: STATUS_TO_CLOUD[data.status] || data.status },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/print/status', method: 'put', data })
}

// 删除打印订单
export async function deletePrint(params) {
  if (isCloudMode()) {
    const res = await callCloudFunction('print', { action: 'remove', data: { id: params.id } })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/print', method: 'delete', params })
}