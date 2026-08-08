/**
 * 数据源模式配置
 * ---------------------------
 * 支持两种模式，通过 localStorage 'dataSourceMode' 或 import.meta.env 切换：
 *   'mock'  -> 使用 axios-mock-adapter 本地模拟（默认）
 *   'cloud' -> 直接调用云开发 CloudBase NoSQL 数据库
 *
 * 切换方式：
 *   1. 浏览器控制台执行： localStorage.setItem('dataSourceMode', 'cloud')
 *      然后刷新页面即可接入真实云环境
 *   2. 切回 Mock： localStorage.setItem('dataSourceMode', 'mock') 并刷新
 *   3. 也可在 .env 中设置 VITE_DATA_SOURCE=cloud/mock 作为全局默认
 */

export const DATA_SOURCE_MODES = Object.freeze({
  MOCK: 'mock',
  CLOUD: 'cloud',
})

const ENV_DEFAULT = (import.meta.env.VITE_DATA_SOURCE || 'mock').toLowerCase()
const FORCE_PRODUCTION_CLOUD = import.meta.env.PROD && import.meta.env.VITE_ALLOW_MOCK !== 'true'

export function getDataSourceMode() {
  if (FORCE_PRODUCTION_CLOUD) return DATA_SOURCE_MODES.CLOUD
  const saved = localStorage.getItem('dataSourceMode')?.toLowerCase()
  if (saved === DATA_SOURCE_MODES.MOCK || saved === DATA_SOURCE_MODES.CLOUD) {
    return saved
  }
  return ENV_DEFAULT === DATA_SOURCE_MODES.CLOUD
    ? DATA_SOURCE_MODES.CLOUD
    : DATA_SOURCE_MODES.MOCK
}

export function setDataSourceMode(mode) {
  const next = String(mode).toLowerCase()
  if (next !== DATA_SOURCE_MODES.MOCK && next !== DATA_SOURCE_MODES.CLOUD) {
    throw new Error(`非法数据源模式: ${mode}，仅支持 mock | cloud`)
  }
  if (FORCE_PRODUCTION_CLOUD && next === DATA_SOURCE_MODES.MOCK) {
    throw new Error('生产环境仅支持 Cloud 模式')
  }
  localStorage.setItem('dataSourceMode', next)
}

export function isCloudMode() {
  return getDataSourceMode() === DATA_SOURCE_MODES.CLOUD
}
