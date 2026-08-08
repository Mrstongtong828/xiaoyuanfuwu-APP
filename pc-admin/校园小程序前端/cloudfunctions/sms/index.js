// cloudfunctions/sms/index.js
// 短信验证码云函数（身份绑定替代方案：OpenID + 手机号验证码 + 宿舍号）
// ---------------------------------------------------------------------------
// 通道：腾讯云短信 SMS（tencentcloud-sdk-nodejs-sms）
//   环境变量：SMS_SECRET_ID / SMS_SECRET_KEY / SMS_SDK_APP_ID /
//             SMS_SIGN_NAME / SMS_TEMPLATE_ID（模板参数：验证码、有效期分钟）
//   未配置时进入「开发模式」：不真正发送，响应中直接返回验证码便于联调；
//   生产环境务必配置后移除 devMode 返回。
// 安全：验证码仅存 SHA-256 哈希；同手机号 60s 重发限制 + 每小时 5 条上限；
//       验证后即标记 used，5 分钟过期。
// ---------------------------------------------------------------------------

const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')
const core = require('./core')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const COLLECTION = 'sms_codes'

// ---------- 腾讯云短信（可选，未配置时走开发模式） ----------

function smsConfigured() {
  return Boolean(
    process.env.SMS_SECRET_ID &&
    process.env.SMS_SECRET_KEY &&
    process.env.SMS_SDK_APP_ID &&
    process.env.SMS_SIGN_NAME &&
    process.env.SMS_TEMPLATE_ID
  )
}

async function sendSms(phone, code) {
  if (!smsConfigured()) {
    return { sent: false, devMode: true, code }
  }
  const tencentcloud = require('tencentcloud-sdk-nodejs-sms')
  const SmsClient = tencentcloud.sms.v20210111.Client
  const client = new SmsClient({
    credential: {
      secretId: process.env.SMS_SECRET_ID,
      secretKey: process.env.SMS_SECRET_KEY,
    },
    region: process.env.SMS_REGION || 'ap-guangzhou',
    profile: { httpProfile: { endpoint: 'sms.tencentcloudapi.com' } },
  })
  const ttlMin = Math.max(1, Math.round(core.CODE_TTL_MS / 60000))
  const res = await client.SendSms({
    PhoneNumberSet: [`+86${phone}`],
    SmsSdkAppId: process.env.SMS_SDK_APP_ID,
    SignName: process.env.SMS_SIGN_NAME,
    TemplateId: process.env.SMS_TEMPLATE_ID,
    TemplateParamSet: [code, String(ttlMin)],
  })
  const status = res.SendStatusSet && res.SendStatusSet[0]
  if (status && status.Code !== 'Ok') {
    throw new Error(`短信发送失败: ${status.Code} ${status.Message || ''}`)
  }
  return { sent: true, devMode: false }
}

// ---------- 主入口 ----------

exports.main = async (event) => {
  const { action, data = {} } = event
  const { OPENID } = cloud.getWXContext()
  const ip = String(event.__clientIP || '')

  try {
    switch (action) {
      // ============ 发送验证码 ============
      case 'sendCode': {
        const phone = String(data?.phone || '').replace(/\D/g, '').slice(0, 11)
        if (!core.isValidPhone(phone)) return fail('请输入正确的 11 位手机号')

        const purpose = String(data?.purpose || 'login').trim()
        if (!core.PURPOSE.includes(purpose)) return fail('用途不合法')

        const recent = await db.collection(COLLECTION)
          .where({ phone, createdAt: _.gt(new Date(Date.now() - 3600 * 1000)) })
          .orderBy('createdAt', 'desc')
          .limit(10)
          .get()
        const policy = core.evaluateSendPolicy(recent.data, Date.now())
        if (!policy.ok) return fail(policy.message)

        const code = core.generateCode()
        await db.collection(COLLECTION).add({
          data: {
            phone,
            codeHash: core.hashCode(code),
            purpose,
            openid: OPENID || '',
            ip,
            expiresAt: new Date(core.computeExpiry()),
            used: false,
            createdAt: db.serverDate(),
          },
        })

        const sendResult = await sendSms(phone, code)
        if (sendResult.devMode) {
          // 开发模式：未配置短信通道，直接返回验证码供联调
          console.warn('[sms] 未配置腾讯云短信环境变量，进入开发模式（验证码直接返回）')
          return success(
            { devMode: true, code, expiresInSec: core.CODE_TTL_MS / 1000 },
            '验证码已生成（开发模式）'
          )
        }
        return success({ devMode: false }, '验证码已发送')
      }

      // ============ 校验验证码 ============
      case 'verifyCode': {
        const phone = String(data?.phone || '').replace(/\D/g, '').slice(0, 11)
        const code = String(data?.code || '').trim()
        if (!core.isValidPhone(phone)) return fail('请输入正确的 11 位手机号')
        if (!core.isValidCode(code)) return fail('请输入 6 位数字验证码')

        const purpose = String(data?.purpose || 'login').trim()
        const where = { phone, used: false, purpose, expiresAt: _.gt(new Date()) }
        const res = await db.collection(COLLECTION)
          .where(where)
          .orderBy('createdAt', 'desc')
          .limit(5)
          .get()
        const target = res.data.find((r) => core.verifyCodeRecord(r, code, Date.now()).ok)
        if (!target) {
          return fail('验证码错误或已失效，请重新获取')
        }
        await db.collection(COLLECTION).doc(target._id).update({
          data: { used: true, usedAt: db.serverDate(), usedBy: OPENID || '' },
        })
        return success({ verified: true, phone }, '验证通过')
      }

      default:
        return fail(`未知的 action: ${action}`)
    }
  } catch (err) {
    console.error('[sms] 云函数错误:', err)
    return fail(err.message || '服务器错误')
  }
}
