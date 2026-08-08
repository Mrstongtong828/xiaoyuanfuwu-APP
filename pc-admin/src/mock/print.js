import { ok, paginate, parseBody } from './_util'

const specs = ['bw', 'color']
const sides = ['single', 'double']
const statuses = ['pending', 'printing', 'done', 'cancelled']
const fileNames = ['高数作业.pdf', '毕业论文.docx', '考研英语真题.pdf', '实验报告.docx', '课程笔记.pdf', '答辩PPT.pptx', '简历.docx', '复习资料.pdf']
const users = ['张同学', '李同学', '王同学', '赵同学', '陈同学', '刘同学']

const list = Array.from({ length: 30 }, (_, i) => {
  const copies = Math.floor(Math.random() * 3) + 1
  const pages = Math.floor(Math.random() * 40) + 5
  const pricePerPage = specs[i % specs.length] === 'color' ? 1.0 : 0.2
  return {
    id: i + 1,
    orderNo: 'P' + String(20260800000 + i),
    fileName: fileNames[i % fileNames.length],
    spec: specs[i % specs.length],
    side: sides[i % sides.length],
    copies,
    pages,
    amount: Number((pages * copies * pricePerPage).toFixed(1)),
    status: statuses[i % statuses.length],
    user: users[i % users.length],
    orderTime: `2026-07-${String((i % 28) + 1).padStart(2, '0')} 16:${String(i % 60).padStart(2, '0')}:30`,
  }
})

export function setupPrintMock(mock) {
  mock.onGet('/api/print/page').reply((config) => {
    const { page, pageSize, orderNo, status } = config.params || {}
    let filtered = list
    if (orderNo) filtered = filtered.filter((i) => i.orderNo.includes(orderNo))
    if (status) filtered = filtered.filter((i) => i.status === status)
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPut('/api/print/status').reply((config) => {
    const { id, status } = parseBody(config)
    const item = list.find((i) => i.id === id)
    if (item) item.status = status
    return ok(item, '状态更新成功')
  })

  mock.onDelete('/api/print').reply((config) => {
    const id = Number(config.params?.id)
    const idx = list.findIndex((i) => i.id === id)
    if (idx > -1) list.splice(idx, 1)
    return ok(null, '删除成功')
  })
}
