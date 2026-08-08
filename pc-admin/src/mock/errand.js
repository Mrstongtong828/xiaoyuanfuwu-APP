import { ok, paginate, nextId, now, parseBody } from './_util'

const types = ['pickup', 'purchase', 'deliver']
const statuses = ['pending', 'doing', 'done', 'cancelled']
const typeLabel = { pickup: '代取快递', purchase: '代买物品', deliver: '代送物品' }
const publishers = ['张同学', '李同学', '王同学', '赵同学', '陈同学', '刘同学']
const addresses = ['北苑1栋', '北苑3栋', '南苑2栋', '南苑5栋', '东门菜鸟驿站', '西门快递柜', '图书馆', '教学楼A区']

const list = Array.from({ length: 32 }, (_, i) => ({
  id: i + 1,
  orderNo: 'E' + String(20260800000 + i),
  type: types[i % types.length],
  fromAddress: addresses[i % addresses.length],
  toAddress: addresses[(i + 3) % addresses.length],
  fee: Math.floor(Math.random() * 20) + 3,
  publisher: publishers[i % publishers.length],
  runner: statuses[i % statuses.length] === 'pending' ? '' : publishers[(i + 2) % publishers.length],
  status: statuses[i % statuses.length],
  remark: ['加急', '大件', '需爬楼', ''][i % 4],
  createTime: `2026-07-${String((i % 28) + 1).padStart(2, '0')} 14:${String(i % 60).padStart(2, '0')}:05`,
}))

export function setupErrandMock(mock) {
  mock.onGet('/api/errand/page').reply((config) => {
    const { page, pageSize, orderNo, type, status } = config.params || {}
    let filtered = list
    if (orderNo) filtered = filtered.filter((i) => i.orderNo.includes(orderNo))
    if (type) filtered = filtered.filter((i) => i.type === type)
    if (status) filtered = filtered.filter((i) => i.status === status)
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPost('/api/errand').reply((config) => {
    const body = parseBody(config)
    const item = {
      ...body,
      id: nextId(),
      orderNo: 'E' + String(20260800000 + list.length),
      status: 'pending',
      runner: '',
      createTime: now(),
    }
    list.unshift(item)
    return ok(item, '新增成功')
  })

  mock.onPut('/api/errand').reply((config) => {
    const body = parseBody(config)
    const idx = list.findIndex((i) => i.id === body.id)
    if (idx > -1) Object.assign(list[idx], body)
    return ok(list[idx], '更新成功')
  })

  mock.onPut('/api/errand/status').reply((config) => {
    const { id, status } = parseBody(config)
    const item = list.find((i) => i.id === id)
    if (item) item.status = status
    return ok(item, '状态更新成功')
  })

  mock.onDelete('/api/errand').reply((config) => {
    const id = Number(config.params?.id)
    const idx = list.findIndex((i) => i.id === id)
    if (idx > -1) list.splice(idx, 1)
    return ok(null, '删除成功')
  })
}
