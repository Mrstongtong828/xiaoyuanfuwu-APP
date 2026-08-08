import MockAdapter from 'axios-mock-adapter'
import service from '@/utils/request'
import { setupAuthMock } from './auth'
import { setupDashboardMock } from './dashboard'
import { setupSecondhandMock } from './secondhand'
import { setupErrandMock } from './errand'
import { setupPickupMock } from './pickup'
import { setupPrintMock } from './print'
import { setupBannerMock } from './banner'
import { setupUserMock } from './user'
import { setupMembershipMock } from './membership'
import { setupAppConfigMock } from './appConfig'
import { setupNoticeMock } from './notice'
import { isCloudMode } from '@/config/dataSource'

// 创建 mock 实例，挂载到 axios service 上
// delayResponse 模拟网络延迟
const mock = new MockAdapter(service, { delayResponse: 200 })

const cloudMode = isCloudMode()
if (cloudMode) {
  // 云模式：全部业务数据都通过云函数 / CloudBase SDK 获取，不注册任何假数据接口。
  // 若有页面漏接了真实数据，axios 请求会落到下方兜底并给出明确提示。
  console.info('[Mock] 当前数据源模式为 cloud，已禁用全部 mock 数据')
} else {
  setupAuthMock(mock)
  setupDashboardMock(mock)
  setupSecondhandMock(mock)
  setupErrandMock(mock)
  setupPickupMock(mock)
  setupPrintMock(mock)
  setupBannerMock(mock)
  setupUserMock(mock)
  setupMembershipMock(mock)
  setupAppConfigMock(mock)
  setupNoticeMock(mock)
}

// 对未匹配的请求返回 404，便于排查
mock.onAny().reply((config) => {
  const mode = cloudMode ? 'cloud' : 'mock'
  console.warn(`[Mock] 未匹配到接口:`, config.method?.toUpperCase(), config.url)
  return [404, { success: false, data: null, msg: `当前 ${mode} 模式未提供该接口: ${config.method} ${config.url}` }]
})

export default mock