// cloudfunctions/pickup/addressMatch.js
// 双重匹配机制（业务核心）纯逻辑
// ---------------------------------------------------------------------------
// 目的：防止他人用相同手机尾号乱查取件码。系统将抓取到的包裹信息与用户
//       在小程序中填写的“标准地址/宿舍号”比对，只有信息一致的包裹才下发
//       取件码与详情。
// 匹配优先级：
//   1. 手机号强匹配：包裹收件手机号 == 用户已绑定（短信验证）手机号
//   2. 地址匹配：包裹收货地址包含用户标准地址（规范化后包含关系）
// ---------------------------------------------------------------------------

// ---------- 地址规范化 ----------

const PUNCT_RE = /[，。,.·、/\\\-—–_（）()【】\[\]<>《》"'"'！!？?：:；;]/g
const FULLWIDTH_RE = /[\uFF01-\uFF5E]/g

/** 全角转半角 */
function toHalfWidth(value) {
  return String(value).replace(FULLWIDTH_RE, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
  )
}

/**
 * 地址规范化，用于模糊比对：
 *  - 去空白/标点、全角转半角、转小写
 *  - 统一楼栋写法：3号楼/3幢/3楼 -> 3栋
 *  - 去掉房间号尾缀：502室/502房/502号 -> 502
 */
function normalizeAddress(value) {
  let text = String(value || '')
    .replace(/\s+/g, '')
    .replace(PUNCT_RE, '')
  text = toHalfWidth(text).toLowerCase()
  // 楼栋写法统一
  text = text
    .replace(/号楼/g, '栋')
    .replace(/幢/g, '栋')
    .replace(/(\d)楼/g, '$1栋')
  // 去掉“室/房/号”尾缀（房间号后）
  text = text.replace(/(\d+)(?:室|房|号)$/, '$1')
  return text
}

/**
 * 地址是否匹配：规范化后较短字符串包含于较长字符串
 * 短串过短（<4 个字符）时视为不可靠，返回 false，避免误匹配
 */
function matchAddress(packageAddress, standardAddress) {
  const pkg = normalizeAddress(packageAddress)
  const std = normalizeAddress(standardAddress)
  if (!pkg || !std) return false
  const short = pkg.length <= std.length ? pkg : std
  const long = pkg.length <= std.length ? std : pkg
  if (short.length < 4) return false
  return long.includes(short)
}

/**
 * 包裹 -> 用户 匹配判定
 * @param {object} pkg  包裹行（需含 phone / recipientAddress 等原始字段）
 * @param {object} user 用户文档（需含 phone / phoneVerified / standardAddress）
 * @returns {{ matched: boolean, reason: 'phone'|'address'|null }}
 */
function matchPackageToUser(pkg, user) {
  if (!pkg || !user) return { matched: false, reason: null }
  // 1) 手机号强匹配：仅当用户手机号已短信验证通过时采用，防止仅填手机号未验证即可看全部
  if (user.phoneVerified === true) {
    const pkgPhone = String(pkg.phone || '').replace(/\D/g, '')
    const userPhone = String(user.phone || '').replace(/\D/g, '')
    if (pkgPhone && userPhone && pkgPhone === userPhone) {
      return { matched: true, reason: 'phone' }
    }
  }
  // 2) 地址匹配
  if (matchAddress(pkg.recipientAddress || pkg.address || '', user.standardAddress)) {
    return { matched: true, reason: 'address' }
  }
  return { matched: false, reason: null }
}

/** 用户绑定状态汇总（小程序端展示用） */
function buildBindingSummary(user) {
  return {
    phone: String(user && user.phone || '').replace(/\D/g, ''),
    phoneVerified: !!(user && user.phoneVerified),
    standardAddress: String(user && user.standardAddress || '').trim(),
    bound: !!(user && (user.standardAddress || (user.phone && user.phoneVerified))),
  }
}

module.exports = {
  normalizeAddress,
  matchAddress,
  matchPackageToUser,
  buildBindingSummary,
}
