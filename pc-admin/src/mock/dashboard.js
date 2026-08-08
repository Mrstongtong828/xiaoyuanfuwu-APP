import { ok } from './_util'

export function setupDashboardMock(mock) {
  mock.onGet('/api/data/overview').reply(() =>
    ok({
      cards: {
        todayOrders: 128,
        activeUsers: 1056,
        secondhandVolume: 342,
        errandOrders: 86,
      },
      // 近 7 日趋势
      trends: {
        dates: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
        secondhand: [42, 38, 55, 48, 60, 78, 72],
        errand: [12, 18, 15, 22, 19, 28, 24],
        print: [8, 10, 7, 12, 9, 14, 11],
        pickup: [32, 28, 35, 30, 40, 52, 45],
      },
      // 业务占比
      categoryRatio: [
        { name: '二手交易', value: 342 },
        { name: '跑腿代办', value: 86 },
        { name: '打印服务', value: 54 },
        { name: '取件查询', value: 210 },
      ],
    })
  )
}
