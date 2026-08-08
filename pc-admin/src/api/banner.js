import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

// 云数据库字段与后台页面字段的映射
const STATUS_TO_CLOUD = { show: 'active', active: 'active', hidden: 'hidden' }
const STATUS_TO_UI = { active: 'show', show: 'show', hidden: 'hidden' }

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
    imageUrl: row.imageUrl || '',
    link: row.linkUrl || row.link || '',
    sort: row.sort ?? 0,
    status: STATUS_TO_UI[row.status] || 'show',
    createTime: formatTime(row.createTime),
  }
}

// 分页查询轮播图（cloud：云函数 list 默认只查 active，后台需要 active+hidden 合并）
export async function getBannerPage(params = {}) {
  if (isCloudMode()) {
    const { page = 1, pageSize = 10, title = '', status = '' } = params
    const statuses = status
      ? [STATUS_TO_CLOUD[status] || status]
      : ['active', 'hidden']
    const merged = []
    for (const st of statuses) {
      const res = await callCloudFunction('banner', {
        action: 'list',
        data: { page: 1, pageSize: 500, status: st },
      })
      if (!res.success) throw new Error(res.message)
      merged.push(...res.data.list)
    }
    merged.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))
    const keyword = String(title || '').trim()
    const filtered = keyword ? merged.filter((i) => String(i.title || '').includes(keyword)) : merged
    const start = (page - 1) * pageSize
    return { success: true, data: { list: filtered.slice(start, start + pageSize).map(mapRow), total: filtered.length }, msg: 'ok' }
  }

  return request({ url: '/banner/page', method: 'get', params })
}

// 新增轮播图
export async function addBanner(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('banner', {
      action: 'create',
      data: {
        title: data.title,
        imageUrl: data.imageUrl,
        linkUrl: data.link || '',
        sort: data.sort ?? 0,
        status: STATUS_TO_CLOUD[data.status] || 'active',
      },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/banner', method: 'post', data })
}

// 更新轮播图
export async function updateBanner(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('banner', {
      action: 'update',
      data: {
        id: data.id,
        title: data.title,
        imageUrl: data.imageUrl,
        linkUrl: data.link || '',
        sort: data.sort ?? 0,
        status: STATUS_TO_CLOUD[data.status] || 'active',
      },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/banner', method: 'put', data })
}

// 更新轮播图状态
export async function updateBannerStatus(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('banner', {
      action: 'update',
      data: { id: data.id, status: STATUS_TO_CLOUD[data.status] || 'active' },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/banner/status', method: 'put', data })
}

// 删除轮播图
export async function deleteBanner(params) {
  if (isCloudMode()) {
    const res = await callCloudFunction('banner', { action: 'remove', data: { id: params.id } })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/banner', method: 'delete', params })
}