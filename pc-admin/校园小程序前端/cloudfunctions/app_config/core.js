// cloudfunctions/app_config/core.js
// 新手引导与数据标准化 纯逻辑（不含 wx-server-sdk，便于单测）
// ---------------------------------------------------------------------------
// 1. 隐私号教程：教用户在淘宝/拼多多/抖音关闭隐私号码（号码保护），
//    否则驿站包裹手机号与用户真实手机号不一致，系统匹配不到包裹。
// 2. 标准地址生成器：用户填宿舍楼栋+房间，自动生成默认收货地址
//    （如：广航北区菜鸟驿站 北四 31X），供一键复制到各平台修改收货地址。
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG = {
  addressPrefix: '广航北区菜鸟驿站',
  privacyGuide: {
    title: '关闭隐私号（号码保护）',
    intro:
      '淘宝 / 拼多多 / 抖音默认开启隐私号码，包裹上的手机号与您的真实手机号不一致，' +
      '系统将无法匹配到您的包裹。请按以下步骤关闭后再查询：',
    platforms: [
      {
        name: '淘宝',
        steps: [
          '打开「手机淘宝」→ 我的 → 设置 → 隐私',
          '找到「号码保护 / 隐私号码」并关闭',
        ],
      },
      {
        name: '拼多多',
        steps: [
          '打开「拼多多」→ 个人中心 → 设置 → 隐私管理',
          '关闭「号码保护 / 收货手机号展示」相关开关',
        ],
      },
      {
        name: '抖音',
        steps: [
          '打开「抖音」→ 我 → 右上角菜单 → 设置 → 隐私设置',
          '关闭「订单号码保护 / 隐私号码」',
        ],
      },
    ],
    videoUrl: '',
  },
}

/** 截断字符串 */
function truncate(value, max = 200) {
  return String(value || '').slice(0, max)
}

/** 规范化平台步骤列表 */
function normalizePlatforms(platforms) {
  if (!Array.isArray(platforms)) return DEFAULT_CONFIG.privacyGuide.platforms.map((p) => ({ ...p, steps: [...p.steps] }))
  const seen = new Set()
  const result = []
  for (const raw of platforms) {
    const name = String(raw && raw.name || '').trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    const steps = Array.isArray(raw.steps)
      ? raw.steps.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 8)
      : []
    if (!steps.length) continue
    result.push({ name, steps })
  }
  return result.length ? result : DEFAULT_CONFIG.privacyGuide.platforms.map((p) => ({ ...p, steps: [...p.steps] }))
}

/** 规范化整份配置（缺失字段回退默认） */
function normalizeConfig(raw = {}) {
  const guide = raw.privacyGuide || {}
  return {
    addressPrefix: String(raw.addressPrefix || '').trim().slice(0, 40) || DEFAULT_CONFIG.addressPrefix,
    privacyGuide: {
      title: truncate(guide.title, 60) || DEFAULT_CONFIG.privacyGuide.title,
      intro: truncate(guide.intro, 500) || DEFAULT_CONFIG.privacyGuide.intro,
      platforms: normalizePlatforms(guide.platforms),
      videoUrl: String(guide.videoUrl || '').trim().slice(0, 300),
    },
  }
}

/**
 * 标准地址生成器
 * @param {object} opts
 * @param {string} opts.prefix 站名前缀（如 广航北区菜鸟驿站）
 * @param {string} opts.building 楼栋（如 北四）
 * @param {string} opts.room 房间（如 31X）
 * @returns {string} 如：广航北区菜鸟驿站 北四 31X
 */
function generateStandardAddress({ prefix, building, room }) {
  const parts = [String(prefix || '').trim(), String(building || '').trim(), String(room || '').trim()]
    .filter(Boolean)
  return parts.join(' ')
}

module.exports = {
  DEFAULT_CONFIG,
  normalizeConfig,
  normalizePlatforms,
  generateStandardAddress,
  truncate,
}
