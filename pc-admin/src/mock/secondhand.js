import { ok, paginate, nextId, now, parseBody } from './_util'

const categories = ['数码电子', '图书教材', '生活用品', '服装鞋包', '运动器材', '其他']
const statuses = ['on_sale', 'sold', 'off_shelf']
const titles = ['iPad Air 5', '高数教材第七版', '小米台灯', 'Nike卫衣', '羽毛球拍', '蓝牙耳机', '四级真题', '桌面收纳盒', '机械键盘', '考研资料']
const sellers = ['张同学', '李同学', '王同学', '赵同学', '陈同学', '刘同学']

const list = Array.from({ length: 36 }, (_, i) => ({
  id: i + 1,
  title: titles[i % titles.length] + (i >= titles.length ? ` ${Math.floor(i / titles.length) + 1}` : ''),
  category: categories[i % categories.length],
  price: Math.floor(Math.random() * 900) + 50,
  seller: sellers[i % sellers.length],
  status: statuses[i % statuses.length],
  views: Math.floor(Math.random() * 500),
  createTime: `2026-07-${String((i % 28) + 1).padStart(2, '0')} 10:${String(i % 60).padStart(2, '0')}:23`,
}))

export function setupSecondhandMock(mock) {
  mock.onGet('/api/secondhand/page').reply((config) => {
    const { page, pageSize, title, category, status } = config.params || {}
    let filtered = list
    if (title) filtered = filtered.filter((i) => i.title.includes(title))
    if (category) filtered = filtered.filter((i) => i.category === category)
    if (status) filtered = filtered.filter((i) => i.status === status)
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPost('/api/secondhand').reply((config) => {
    const body = parseBody(config)
    const item = { ...body, id: nextId(), views: 0, createTime: now() }
    list.unshift(item)
    return ok(item, '新增成功')
  })

  mock.onPut('/api/secondhand').reply((config) => {
    const body = parseBody(config)
    const idx = list.findIndex((i) => i.id === body.id)
    if (idx > -1) Object.assign(list[idx], body)
    return ok(list[idx], '更新成功')
  })

  mock.onPut('/api/secondhand/status').reply((config) => {
    const { id, status } = parseBody(config)
    const item = list.find((i) => i.id === id)
    if (item) item.status = status
    return ok(item, '状态更新成功')
  })

  mock.onDelete('/api/secondhand').reply((config) => {
    const id = Number(config.params?.id)
    const idx = list.findIndex((i) => i.id === id)
    if (idx > -1) list.splice(idx, 1)
    return ok(null, '删除成功')
  })
}
