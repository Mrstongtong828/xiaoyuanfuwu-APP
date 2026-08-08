import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

// 云数据库字段与后台页面字段的映射
const STATUS_TO_CLOUD = { published: 'active', active: 'active', draft: 'draft' }
const STATUS_TO_UI = { active: 'published', published: 'published', draft: 'draft' }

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
    content: row.content || '',
    scope: row.scope || (row.type === 'freshman' ? 'freshman' : 'all'),
    status: STATUS_TO_UI[row.status] || 'draft',
    publishTime: formatTime(row.createTime),
    top: !!row.top,
  }
}

// 分页查询公告（cloud：云函数 list 默认只查 active，后台需要 active+draft 合并）
export async function getNoticePage(params = {}) {
  if (isCloudMode()) {
    const { page = 1, pageSize = 10, title = '', status = '' } = params
    const statuses = status ? [STATUS_TO_CLOUD[status] || status] : ['active', 'draft']
    const merged = []
    for (const st of statuses) {
      const res = await callCloudFunction('notice', {
        action: 'list',
        data: { page: 1, pageSize: 500, status: st },
      })
      if (!res.success) throw new Error(res.message)
      merged.push(...res.data.list)
    }
    merged.sort((a, b) => {
      if (!!a.top !== !!b.top) return a.top ? -1 : 1
      return new Date(b.createTime || 0) - new Date(a.createTime || 0)
    })
    const keyword = String(title || '').trim()
    const filtered = keyword ? merged.filter((i) => String(i.title || '').includes(keyword)) : merged
    const start = (page - 1) * pageSize
    return { success: true, data: { list: filtered.slice(start, start + pageSize).map(mapRow), total: filtered.length }, msg: 'ok' }
  }

  return request({ url: '/notice/page', method: 'get', params })
}

// 新增公告
export async function addNotice(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('notice', {
      action: 'create',
      data: {
        title: data.title,
        content: data.content || '',
        type: data.scope === 'freshman' ? 'freshman' : 'notice',
        level: 'info',
        status: STATUS_TO_CLOUD[data.status] || 'active',
        top: !!data.top,
      },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/notice', method: 'post', data })
}

// 更新公告
export async function updateNotice(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('notice', {
      action: 'update',
      data: {
        id: data.id,
        title: data.title,
        content: data.content || '',
        type: data.scope === 'freshman' ? 'freshman' : 'notice',
        level: 'info',
        status: STATUS_TO_CLOUD[data.status] || 'active',
        top: !!data.top,
      },
    })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/notice', method: 'put', data })
}

// 删除公告
export async function deleteNotice(params) {
  if (isCloudMode()) {
    const res = await callCloudFunction('notice', { action: 'remove', data: { id: params.id } })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/notice', method: 'delete', params })
}