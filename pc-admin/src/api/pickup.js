/**
 * 取件码管理 API
 * 双模式：mock / cloud
 * cloud 模式调用云函数 pickup
 * 包含菜鸟驿站开放平台对接（taobao.cainiao.station.package.query）相关接口
 */

import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

/**
 * 分页查询取件记录
 * @param {{ page?: number, pageSize?: number, keyword?: string, status?: string, batchId?: string }} params
 */
export async function getPickupPage(params = {}) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'list',
      data: params,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/page',
    method: 'get',
    params,
  })
}

/**
 * 批量导入取件记录（从 Excel 解析后的数组）
 * @param {{ records: Array, batchId?: string }} data
 */
export async function batchImportPickup(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'batchImport',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  // Mock 模式支持导入，记录只保存在当前浏览器会话内
  return request({
    url: '/pickup/batchImport',
    method: 'post',
    data,
  })
}

/**
 * 获取批次列表
 */
export async function getPickupBatchList() {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'batchList',
      data: {},
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/batchList',
    method: 'get',
  })
}

/**
 * 清空指定批次数据
 * @param {{ batchId: string }} data
 */
export async function clearPickupBatch(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'clearBatch',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/clearBatch',
    method: 'post',
    data,
  })
}
/**
 * 批量清空多个批次
 * @param {{ batchIds: string[] }} data
 */
export async function batchClearPickupBatches(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'batchClearBatches',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/batchClear',
    method: 'post',
    data,
  })
}

/**
 * 删除单条取件记录
 * @param {{ id: string }} params
 */
export async function deletePickup(params) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'remove',
      data: params,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup',
    method: 'delete',
    params,
  })
}
/**
 * 批量删除取件记录
 * @param {{ ids: string[] }} data
 */
export async function batchDeletePickup(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'batchRemove',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/batchDelete',
    method: 'post',
    data,
  })
}

/**
 * 确认取件（将记录标记为已取件）
 * @param {{ id: string }} data
 */
export async function confirmPickup(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'pickup',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/confirm',
    method: 'post',
    data,
  })
}

/**
 * 取件码规则列表（必出取件码规则引擎）
 */
export async function getPickupRules() {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', { action: 'rulesList', data: {} })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/pickup/rules', method: 'get' })
}

/**
 * 保存取件码规则（新增/编辑/启停）
 * @param {{ id?: string, name: string, expression: string, enabled: boolean }} data
 */
export async function savePickupRule(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', { action: 'rulesSave', data })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/pickup/rules', method: 'post', data })
}

/**
 * 查询审计日志
 * @param {{ page?: number, pageSize?: number }} params
 */
export async function getPickupAuditList(params = {}) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', { action: 'auditList', data: params })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({ url: '/pickup/audit', method: 'get', params })
}

/**
 * 手动新增取件记录
 * @param {Object} data 单条取件记录
 */
export async function createPickup(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'create',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/create',
    method: 'post',
    data,
  })
}

/**
 * 菜鸟：实时查询取件码（手机尾号或运单号）
 * @param {{ phoneSuffix?: string, mailNo?: string }} data
 */
export async function queryCainiaoPackage(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'cainiaoQuery',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/cainiao/query',
    method: 'post',
    data,
  })
}

/**
 * 菜鸟：读取对接配置（脱敏）
 */
export async function getCainiaoConfig() {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'cainiaoConfig',
      data: {},
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/cainiao/config',
    method: 'get',
  })
}

/**
 * 菜鸟：保存对接配置
 * @param {{ appKey: string, appSecret: string, session: string, stationId: string, enabled: boolean }} data
 */
export async function saveCainiaoConfig(data) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'cainiaoSaveConfig',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/cainiao/config',
    method: 'post',
    data,
  })
}

/**
 * 菜鸟：测试连接
 */
export async function testCainiao(data = {}) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'cainiaoTest',
      data,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/cainiao/test',
    method: 'post',
    data,
  })
}

/**
 * 菜鸟：手动清理过期缓存记录
 */
export async function cleanCainiaoCache() {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'cainiaoCleanCache',
      data: {},
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/cainiao/clean',
    method: 'post',
  })
}

/**
 * 菜鸟：清理记录（监控）
 * @param {{ page?: number, pageSize?: number }} params
 */
export async function getCainiaoCleanLogs(params = {}) {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'cainiaoCleanLogs',
      data: params,
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/cainiao/clean-logs',
    method: 'get',
    params,
  })
}

/**
 * 菜鸟：测试订阅消息通知
 */
export async function testCainiaoNotify() {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', {
      action: 'cainiaoNotifyTest',
      data: {},
    })
    if (!res.success) throw new Error(res.message)
    return res
  }

  return request({
    url: '/pickup/cainiao/notify-test',
    method: 'post',
  })
}

/**
 * 创建无人值守同步设备。设备密钥只在本次响应中返回。
 * @param {{ name: string }} data
 */
export async function createPickupSyncDevice(data) {
  if (!isCloudMode()) throw new Error('无人值守设备只能在云端模式配置')
  const res = await callCloudFunction('pickup', { action: 'syncDeviceCreate', data })
  if (!res.success) throw new Error(res.message)
  return res
}

/** 获取无人值守同步设备列表（已脱敏） */
export async function getPickupSyncDevices() {
  if (!isCloudMode()) return { success: true, data: { list: [] } }
  const res = await callCloudFunction('pickup', { action: 'syncDeviceList', data: {} })
  if (!res.success) throw new Error(res.message)
  return res
}

/** 撤销无人值守同步设备 */
export async function revokePickupSyncDevice(data) {
  if (!isCloudMode()) throw new Error('无人值守设备只能在云端模式配置')
  const res = await callCloudFunction('pickup', { action: 'syncDeviceRevoke', data })
  if (!res.success) throw new Error(res.message)
  return res
}


