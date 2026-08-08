/**
 * 新手引导与数据标准化 后台 API
 * 双模式数据源：mock（axios）/ cloud（app_config 云函数）
 * 配置项：标准地址前缀 + 隐私号教程（标题/说明/平台步骤/视频）
 */

import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

const FUNC = 'app_config'

async function cf(action, data = {}) {
  const res = await callCloudFunction(FUNC, { action, data })
  if (!res.success) throw new Error(res.message)
  return res
}

/**
 * 读取新手引导配置
 */
export async function getAppConfig() {
  if (isCloudMode()) return cf('get')
  return request({ url: '/app-config', method: 'get' })
}

/**
 * 保存新手引导配置
 * @param {{ addressPrefix: string, privacyGuide: object }} data
 */
export async function saveAppConfig(data) {
  if (isCloudMode()) return cf('save', data)
  return request({ url: '/app-config', method: 'put', data })
}
