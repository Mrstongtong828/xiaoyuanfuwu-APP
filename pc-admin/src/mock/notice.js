import { ok, paginate, nextId, now, parseBody } from './_util'

const titles = [
  '关于开展校园二手集市活动的通知',
  '跑腿服务规范与安全提醒',
  '打印服务价格调整公告',
  '取件驿站暑期营业时间通知',
  '校园生活服务平台上线公告',
  '关于禁止违规交易的声明',
]
const contents = [
  '为促进校园资源循环利用，定于本周末在学生活动中心举办二手集市活动，欢迎同学们踊跃参与。',
  '请各位同学在使用跑腿服务时注意个人信息安全，贵重物品建议当面交接。',
  '即日起打印服务价格调整：黑白单面0.2元/页，彩色1.0元/页，双面打印享9折。',
  '暑期取件驿站营业时间调整为每日9:00-18:00，请合理安排取件时间。',
  '校园生活服务平台正式上线，涵盖二手市场、跑腿、取件、打印等服务，欢迎使用。',
  '平台严禁发布违禁品及虚假信息，一经发现将封禁账号并移交学校处理。',
]
const statuses = ['published', 'draft']
const scopes = ['all', 'all', 'all', 'freshman', 'all', 'all']

const list = Array.from({ length: 6 }, (_, i) => ({
  id: i + 1,
  title: titles[i],
  content: contents[i],
  scope: scopes[i],
  status: statuses[i % 2],
  top: i === 0,
  publishTime: `2026-07-${String(i + 1).padStart(2, '0')} 10:00:00`,
}))

export function setupNoticeMock(mock) {
  mock.onGet('/api/notice/page').reply((config) => {
    const { page, pageSize, title, status } = config.params || {}
    let filtered = list
    if (title) filtered = filtered.filter((i) => i.title.includes(title))
    if (status) filtered = filtered.filter((i) => i.status === status)
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPost('/api/notice').reply((config) => {
    const body = parseBody(config)
    const item = {
      ...body,
      id: nextId(),
      status: body.status || 'draft',
      publishTime: body.status === 'published' ? now() : '',
    }
    list.unshift(item)
    return ok(item, '新增成功')
  })

  mock.onPut('/api/notice').reply((config) => {
    const body = parseBody(config)
    const idx = list.findIndex((i) => i.id === body.id)
    if (idx > -1) {
      Object.assign(list[idx], body)
      if (body.status === 'published' && !list[idx].publishTime) {
        list[idx].publishTime = now()
      }
    }
    return ok(list[idx], '更新成功')
  })

  mock.onDelete('/api/notice').reply((config) => {
    const id = Number(config.params?.id)
    const idx = list.findIndex((i) => i.id === id)
    if (idx > -1) list.splice(idx, 1)
    return ok(null, '删除成功')
  })
}
