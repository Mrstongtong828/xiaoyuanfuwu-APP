import request from '@/utils/request'
import { isCloudMode } from '@/config/dataSource'
import { callCloudFunction } from '@/utils/cloudbase'

// 获取数据概览
// cloud 模式：调用 pickup 云函数 stats，返回真实聚合统计（取件/用户/二手/跑腿/打印）
export async function getOverview() {
  if (isCloudMode()) {
    const res = await callCloudFunction('pickup', { action: 'stats', data: {} })
    if (!res.success) throw new Error(res.message)
    return res
  }
  return request({
    url: '/data/overview',
    method: 'get',
  })
}