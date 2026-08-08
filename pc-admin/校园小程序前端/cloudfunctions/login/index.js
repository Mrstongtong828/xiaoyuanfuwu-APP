// cloudfunctions/login/index.js
const cloud = require('wx-server-sdk')

// 初始化云开发
cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()

  // 小程序调用必定带有 OPENID；异常场景（如外部直接调用）给出明确提示
  if (!OPENID) {
    return { success: false, data: null, message: '未获取到用户身份，请重新进入小程序' }
  }

  // 登录页提交的资料（昵称 / 手机号 / 头像），可选；仅更新用户主动提供的字段
  const profile = event.profile || {}
  const profileNickName = String(profile.nickName || '').trim()
  const profilePhone = String(profile.phone || '').trim().replace(/\D/g, '').slice(0, 20)
  const profileAvatar = String(profile.avatarUrl || '').trim()
  const profileStandardAddress = String(profile.standardAddress || '').trim().slice(0, 60)

  // 简化登录：直接使用微信 OpenID + 用户填写的昵称、手机号、宿舍号
  // 不再需要短信验证码，降低用户使用门槛

  // 查询数据库中是否存在用户
  const db = cloud.database()
  const users = db.collection('users')
  
  try {
    const userRes = await users.where({
      _openid: OPENID
    }).get()
    
    let userData
    
    if (userRes.data.length === 0) {
      // 用户不存在，创建新用户（昵称/手机号/头像来自登录页，缺失则用默认值）
      const addRes = await users.add({
        data: {
          _openid: OPENID,
          createTime: db.serverDate(),
          lastLoginTime: db.serverDate(),
          nickName: profileNickName || '微信用户',
          phone: profilePhone,
          phoneVerified: !!profilePhone,
          standardAddress: profileStandardAddress,
          avatarUrl: profileAvatar,
          status: 'active',
          // 会员与免费额度（半自动计费）：
          // 新用户绑定后自动发放 10 次免费查询权益，会员开通后无限次
          isVip: false,
          vipExpireAt: null,
          freeQuotaTotal: Number(process.env.MEMBERSHIP_FREE_QUOTA_TOTAL || 10) || 10,
          freeQuotaUsed: 0
        }
      })
      userData = {
        _id: addRes._id,
        _openid: OPENID,
        nickName: profileNickName || '微信用户',
        phone: profilePhone,
        phoneVerified: !!profilePhone,
        standardAddress: profileStandardAddress,
        avatarUrl: profileAvatar,
        isNewUser: true
      }
    } else {
      // 用户存在：更新最后登录时间；若提交了资料则一并更新
      const user = userRes.data[0]
      const patch = { lastLoginTime: db.serverDate() }
      // 老用户会员字段兜底：缺失时补齐默认免费额度（半自动计费）
      if (user.isVip === undefined) {
        patch.isVip = false
        patch.vipExpireAt = null
      }
      if (user.freeQuotaTotal === undefined) {
        patch.freeQuotaTotal = Number(process.env.MEMBERSHIP_FREE_QUOTA_TOTAL || 10) || 10
      }
      if (user.freeQuotaUsed === undefined) {
        patch.freeQuotaUsed = 0
      }
      if (profileNickName) patch.nickName = profileNickName
      if (profilePhone) {
        patch.phone = profilePhone
        patch.phoneVerified = true
      }
      if (profileStandardAddress) patch.standardAddress = profileStandardAddress
      if (profileAvatar) patch.avatarUrl = profileAvatar
      if (profileNickName || profilePhone || profileStandardAddress || profileAvatar) patch.updateTime = db.serverDate()
      await users.doc(user._id).update({ data: patch })
      userData = { ...user, ...patch, isNewUser: false }
    }
    
    return {
      success: true,
      data: userData,
      message: '登录成功'
    }
  } catch (err) {
    console.error('登录失败:', err)
    return {
      success: false,
      data: null,
      message: '登录失败: ' + err.message
    }
  }
}
