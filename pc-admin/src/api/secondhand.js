import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

// 云数据库状态 <-> 后台页面状态
const STATUS_TO_CLOUD = { on_sale: 'on', sold: 'sold', off_shelf: 'offline' }
const STATUS_TO_UI = { on: 'on_sale', offline: 'off_shelf', sold: 'sold' }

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
    title: row.title || '',
    category: row.category || '',
    price: row.price ?? 0,
    seller: row.seller || row._openid || '',
    status: STATUS_TO_UI[row.status] || row.status || 'on_sale',
    views: row.views ?? 0,
    createTime: formatTime(row.createTime),
  }
}

// 分页查询二手商品
export async function getSecondhandPage(params = {}) {
  if (isCloudMode()) {
    const { page = 1, pageSize = 10, title = '', category = '', status = '' } = params
    // 云函数 list 按单个 status 过滤；后台“全部”合并 on/offline/sold
    const statuses = status ? [STATUS_TO_CLOUD[status] || status] : ['on', 'offline', 'sold']
    const merged = []
    for (const st of statuses) {
      const res = await callCloudFunction('secondhand', {
        action: 'list',
        data: { page: 1, pageSize: 500, keyword: title, category, status: st },
      })
      if (!res.success) throw new Error(res.message)
      merged.push(...res.data.list)
    }
    merged.sort((a, b) => new Date(b.createTime || 0) - new Date(a.createTime || 0))
    const start = (page - 1) * pageSize
    return { success: true, data: { list: merged.slice(start, start + pageSize).map(mapRow), total: merged.length }, msg: 'ok' }
  }

  return request({ url: '/secondhand/page', method: 'get', params })
}

// 新增二手商品
export async function addSecondhand(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('secondhand', {
      action: 'publish',
      data: {
        title: data.title,
        description: data.description || '',
        category: data.category || '',
        price: data.price ?? 0,
        images: data.images || [],
        condition: data.condition || 'new',
      },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/secondhand', method: 'post', data })
}

// 更新二手商品
export async function updateSecondhand(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('secondhand', {
      action: 'update',
      data: {
        id: data.id,
        title: data.title,
        category: data.category,
        price: data.price,
        seller: data.seller,
        status: STATUS_TO_CLOUD[data.status] || data.status || 'on',
      },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/secondhand', method: 'put', data })
}

// 更新二手商品状态
export async function updateSecondhandStatus(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('secondhand', {
      action: 'update',
      data: { id: data.id, status: STATUS_TO_CLOUD[data.status] || data.status },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/secondhand/status', method: 'put', data })
}

// 删除二手商品
export async function deleteSecondhand(params) {
  if (isCloudMode()) {
    const res = await callCloudFunction('secondhand', { action: 'remove', data: { id: params.id } })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/secondhand', method: 'delete', params })
}