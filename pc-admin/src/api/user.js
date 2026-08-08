/**
 * 后台用户管理 API
 * 双模式数据源：
 *   mock  模式 -> 走 axios request + Mock Adapter（原有实现）
 *   cloud 模式 -> 直接调用 CloudBase NoSQL 数据库（users 集合）
 *
 * 切换方式：浏览器控制台执行：
 *   localStorage.setItem('dataSourceMode', 'cloud')  // 或 'mock'
 *   刷新页面
 */

import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { queryPage, updateDoc, deleteDoc, getTempFileURLs } from '@/utils/cloudbase'

const COLLECTION = 'users'

function formatTime(value) {
  if (!value) return ''
  const t = value && value.$date ? new Date(value.$date) : new Date(value)
  if (isNaN(t.getTime())) return String(value || '')
  const pad = (n) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`
}

// 云数据库文档字段 -> 后台表格字段（小程序 users 文档：_id/nickName/phone/avatarUrl/createTime/status）
function mapRow(u) {
  return {
    ...u,
    id: u._id,
    nickname: u.nickName || u.nickname || u.username || '微信用户',
    avatar: u._tempAvatar || u.avatarUrl || u.avatar || '',
    studentNo: u.studentNo || '',
    phone: u.phone || '',
    registerTime: formatTime(u.createTime),
    status: u.status === 'active' ? 'normal' : (u.status || 'normal'),
  }
}

/**
 * 分页查询小程序用户
 * @param {{ page?: number, pageSize?: number, nickname?: string, phone?: string, status?: string }} params
 */
export async function getUserPage(params = {}) {
  if (isCloudMode()) {
    const { page, pageSize, nickname, phone, status } = params
    const filters = {}
    if (nickname) filters.nickNameLike = nickname
    if (phone) filters.phoneLike = phone
    if (status) filters.status = status === 'normal' ? 'active' : status

    const { list, total } = await queryPage(COLLECTION, {
      page: page ?? 1,
      pageSize: pageSize ?? 10,
      filters,
      sort: [{ key: 'createTime', direction: -1 }],
    })
    // 头像 fileID(cloud://) 网页端无法直接渲染，批量换取临时链接
    const avatarMap = await getTempFileURLs(list.map((u) => u.avatarUrl || ''))
    return {
      success: true,
      data: {
        list: list.map((u) => mapRow({ ...u, _tempAvatar: avatarMap[u.avatarUrl] || '' })),
        total,
      },
      msg: 'ok',
    }
  }

  return request({
    url: '/wxuser/page',
    method: 'get',
    params,
  })
}

/**
 * 更新用户状态（正常 normal / 封禁 banned）
 * @param {{ id: string, status: 'normal' | 'banned' }} data
 */
export async function updateUserStatus(data) {
  if (isCloudMode()) {
    const updated = await updateDoc(
      COLLECTION,
      { _id: data.id },
      { status: data.status === 'banned' ? 'banned' : 'active', updateTime: Date.now() }
    )
    if (updated === 0) {
      throw new Error('未找到匹配的用户，状态更新失败')
    }
    return { success: true, data: null, msg: '状态更新成功' }
  }

  return request({
    url: '/wxuser/status',
    method: 'put',
    data,
  })
}

/**
 * 删除用户
 * @param {{ id: string }} params
 */
export async function deleteUser(params) {
  if (isCloudMode()) {
    const deleted = await deleteDoc(COLLECTION, { _id: params.id })
    if (deleted === 0) {
      throw new Error('未找到匹配的用户，删除失败')
    }
    return { success: true, data: null, msg: '删除成功' }
  }

  return request({
    url: '/wxuser',
    method: 'delete',
    params,
  })
}