import { ok, paginate, nextId, now, parseBody } from './_util'

const titles = ['开学季二手集市上线', '跑腿服务升级公告', '打印店营业时间调整', '取件驿站搬迁通知', '校园生活节活动', '二手交易规范公告']
const statuses = ['show', 'hidden']
// 用 picsum 占位图作为轮播图
const images = [
  'https://picsum.photos/seed/c1/750/300',
  'https://picsum.photos/seed/c2/750/300',
  'https://picsum.photos/seed/c3/750/300',
  'https://picsum.photos/seed/c4/750/300',
  'https://picsum.photos/seed/c5/750/300',
  'https://picsum.photos/seed/c6/750/300',
]

const list = Array.from({ length: 6 }, (_, i) => ({
  id: i + 1,
  title: titles[i],
  imageUrl: images[i],
  link: '/pages/activity/' + (i + 1),
  sort: i + 1,
  status: statuses[i % 2],
  createTime: `2026-07-${String(i + 1).padStart(2, '0')} 10:00:00`,
}))

export function setupBannerMock(mock) {
  mock.onGet('/api/banner/page').reply((config) => {
    const { page, pageSize, title, status } = config.params || {}
    let filtered = list
    if (title) filtered = filtered.filter((i) => i.title.includes(title))
    if (status) filtered = filtered.filter((i) => i.status === status)
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPost('/api/banner').reply((config) => {
    const body = parseBody(config)
    const item = { ...body, id: nextId(), createTime: now() }
    list.unshift(item)
    return ok(item, '新增成功')
  })

  mock.onPut('/api/banner').reply((config) => {
    const body = parseBody(config)
    const idx = list.findIndex((i) => i.id === body.id)
    if (idx > -1) Object.assign(list[idx], body)
    return ok(list[idx], '更新成功')
  })

  mock.onPut('/api/banner/status').reply((config) => {
    const { id, status } = parseBody(config)
    const item = list.find((i) => i.id === id)
    if (item) item.status = status
    return ok(item, '状态更新成功')
  })

  mock.onDelete('/api/banner').reply((config) => {
    const id = Number(config.params?.id)
    const idx = list.findIndex((i) => i.id === id)
    if (idx > -1) list.splice(idx, 1)
    return ok(null, '删除成功')
  })
}
