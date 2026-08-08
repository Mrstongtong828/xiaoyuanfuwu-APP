import { ok, fail, parseBody } from './_util'

const DEFAULT_GUIDE = {
  title: '关闭隐私号（号码保护）',
  intro: '淘宝 / 拼多多 / 抖音默认开启隐私号码，包裹上的手机号与您的真实手机号不一致，系统将无法匹配到您的包裹。请按以下步骤关闭后再查询：',
  platforms: [
    { name: '淘宝', steps: ['打开「手机淘宝」→ 我的 → 设置 → 隐私', '关闭「号码保护 / 隐私号码」'] },
    { name: '拼多多', steps: ['打开「拼多多」→ 个人中心 → 设置 → 隐私管理', '关闭「号码保护 / 收货手机号展示」相关开关'] },
    { name: '抖音', steps: ['打开「抖音」→ 我 → 右上角菜单 → 设置 → 隐私设置', '关闭「订单号码保护 / 隐私号码」'] }
  ],
  videoUrl: ''
}

let config = {
  addressPrefix: '广航北区菜鸟驿站',
  privacyGuide: JSON.parse(JSON.stringify(DEFAULT_GUIDE))
}

export function setupAppConfigMock(mock) {
  mock.onGet('/api/app-config').reply(() => ok(JSON.parse(JSON.stringify(config))))

  mock.onPut('/api/app-config').reply((req) => {
    const body = parseBody(req)
    const prefix = String(body.addressPrefix || '').trim()
    if (!prefix) return fail('请填写标准地址前缀（站名前缀）')
    const guide = body.privacyGuide || {}
    const platforms = (Array.isArray(guide.platforms) ? guide.platforms : [])
      .map((p) => ({ name: String(p.name || '').trim(), steps: (p.steps || []).map((s) => String(s || '').trim()).filter(Boolean) }))
      .filter((p) => p.name && p.steps.length)
    config = {
      addressPrefix: prefix,
      privacyGuide: {
        title: String(guide.title || '').trim() || DEFAULT_GUIDE.title,
        intro: String(guide.intro || '').trim() || DEFAULT_GUIDE.intro,
        platforms: platforms.length ? platforms : JSON.parse(JSON.stringify(DEFAULT_GUIDE.platforms)),
        videoUrl: String(guide.videoUrl || '').trim()
      }
    }
    return ok(JSON.parse(JSON.stringify(config)), '配置已保存')
  })
}
