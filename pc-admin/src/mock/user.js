import { ok, paginate, parseBody } from './_util'

const nicknames = ['校园小达人', '学霸君', '运动健将', '文艺青年', '吃货一枚', '图书馆常客', '夜猫子', '阳光少年']
const statuses = ['normal', 'banned']
const colleges = ['计算机学院', '经管学院', '文学院', '机械学院', '外语学院', '艺术学院']

const list = Array.from({ length: 38 }, (_, i) => ({
  id: i + 1,
  nickname: nicknames[i % nicknames.length] + (i >= nicknames.length ? i : ''),
  avatar: 'https://picsum.photos/seed/u' + (i + 1) + '/64/64',
  phone: '13' + String(100000000 + Math.floor(Math.random() * 899999999)),
  studentNo: '2026' + String(10000 + i).padStart(5, '0'),
  college: colleges[i % colleges.length],
  registerTime: `2026-0${(i % 6) + 1}-${String((i % 28) + 1).padStart(2, '0')} ${String(i % 24).padStart(2, '0')}:00:00`,
  status: statuses[i % 5 === 0 ? 1 : 0],
}))

export function setupUserMock(mock) {
  mock.onGet('/api/wxuser/page').reply((config) => {
    const { page, pageSize, nickname, phone, status } = config.params || {}
    let filtered = list
    if (nickname) filtered = filtered.filter((i) => i.nickname.includes(nickname))
    if (phone) filtered = filtered.filter((i) => i.phone.includes(phone))
    if (status) filtered = filtered.filter((i) => i.status === status)
    return ok(paginate(filtered, { page, pageSize }))
  })

  mock.onPut('/api/wxuser/status').reply((config) => {
    const { id, status } = parseBody(config)
    const item = list.find((i) => i.id === id)
    if (item) item.status = status
    return ok(item, '状态更新成功')
  })

  mock.onDelete('/api/wxuser').reply((config) => {
    const id = Number(config.params?.id)
    const idx = list.findIndex((i) => i.id === id)
    if (idx > -1) list.splice(idx, 1)
    return ok(null, '删除成功')
  })
}
