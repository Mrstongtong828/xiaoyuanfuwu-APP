/**
 * 会员与计费系统（半自动模式）后台 API
 * 双模式数据源：
 *   mock  模式 -> 走 axios request + Mock Adapter
 *   cloud 模式 -> 调用 membership 云函数
 *
 * 业务：充值审核单处理（通过/拒绝）、会员用户开通/延长/取消、
 *       免费查询额度重置、计费配置（套餐/收款码）维护。
 */

import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

const FUNC = 'membership'

async function cf(action, data = {}) {
  const res = await callCloudFunction(FUNC, { action, data })
  if (!res.success) throw new Error(res.message)
  return res
}

/**
 * 读取计费配置（套餐 / 免费额度 / 收款码）
 */
export async function getMembershipConfig() {
  if (isCloudMode()) return cf('getConfig')
  return request({ url: '/membership/config', method: 'get' })
}

/** 会员经营概览 */
export async function getMembershipDashboard() {
  if (isCloudMode()) return cf('dashboard')
  return request({ url: '/membership/dashboard', method: 'get' })
}

/**
 * 充值审核单分页
 * @param {{ page?, pageSize?, keyword?, status? }} params
 */
export async function getOrderPage(params = {}) {
  if (isCloudMode()) return cf('orderList', params)
  return request({ url: '/membership/orders', method: 'get', params })
}

/**
 * 通过充值审核单（开通/顺延会员）
 * @param {{ id: string, adminNote?: string }} data
 */
export async function approveOrder(data) {
  if (isCloudMode()) return cf('orderApprove', data)
  return request({ url: '/membership/orders/approve', method: 'post', data })
}

/**
 * 拒绝充值审核单
 * @param {{ id: string, adminNote?: string }} data
 */
export async function rejectOrder(data) {
  if (isCloudMode()) return cf('orderReject', data)
  return request({ url: '/membership/orders/reject', method: 'post', data })
}

/**
 * 会员用户分页
 * @param {{ page?, pageSize?, keyword?, isVip?, status? }} params
 */
export async function getUserMemberPage(params = {}) {
  if (isCloudMode()) return cf('userList', params)
  return request({ url: '/membership/users', method: 'get', params })
}

/** 会员操作审计日志 */
export async function getMembershipOpsPage(params = {}) {
  if (isCloudMode()) return cf('opsList', params)
  return request({ url: '/membership/ops', method: 'get', params })
}

/**
 * 手动开通/顺延/取消会员
 * @param {{ userId: string, action: 'grant'|'extend'|'revoke', planId?: string, days?: number, note?: string }} data
 */
export async function setUserVip(data) {
  if (isCloudMode()) return cf('userSetVip', data)
  return request({ url: '/membership/users/vip', method: 'post', data })
}

/**
 * 重置用户免费查询额度
 * @param {{ userId: string, used?: number }} data
 */
export async function resetUserQuota(data) {
  if (isCloudMode()) return cf('userResetQuota', data)
  return request({ url: '/membership/users/quota', method: 'post', data })
}

/**
 * 保存计费配置
 * @param {{ plans: Array, freeQuotaTotal: number, qrCodeUrl: string, contactText: string, notice: string, enabled: boolean }} data
 */
export async function saveMembershipConfig(data) {
  if (isCloudMode()) return cf('configSave', data)
  return request({ url: '/membership/config', method: 'put', data })
}
