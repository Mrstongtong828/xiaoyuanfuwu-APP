// 统一 mock 响应格式，与 utils/request.js 响应拦截器兼容
// 拦截器期望 response.data 形如 { success, data, msg }
export const ok = (data = null, msg = 'ok') => [200, { success: true, data, msg }]

export const fail = (msg = '请求失败') => [200, { success: false, data: null, msg }]

// 分页切片
export const paginate = (list, { page = 1, pageSize = 10 } = {}) => {
  const current = Number(page) || 1
  const size = Number(pageSize) || 10
  const start = (current - 1) * size
  return {
    list: list.slice(start, start + size),
    total: list.length,
    page: current,
    pageSize: size,
  }
}

// 自增 id
let _seq = 1000
export const nextId = () => ++_seq

// 简单延迟模拟网络
export const delay = (ms = 200) => new Promise((r) => setTimeout(r, ms))

// 当前时间字符串 YYYY-MM-DD HH:mm:ss
export const now = () => {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

// 解析请求 body
export const parseBody = (config) => {
  try {
    return JSON.parse(config.data || '{}')
  } catch (e) {
    return {}
  }
}
