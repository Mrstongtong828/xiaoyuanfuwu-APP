const cloudApi = require('../../../utils/cloud.js')
const pickupHistory = require('../../../utils/pickupHistory.js')

const USER_STORAGE_KEY = 'mineUserInfo'
const APP_VERSION = '1.0.0'

function getWindowInfo() {
  try {
    return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
  } catch (error) {
    console.warn('获取窗口信息失败', error)
    return { statusBarHeight: 20 }
  }
}

function maskPhone(phone) {
  const value = String(phone || '')
  if (!value) return ''
  if (value.length < 7) return value
  return value.slice(0, 3) + '****' + value.slice(-4)
}

function normalizeUser(user) {
  if (!user) return null
  const nickName = user.nickName || '微信用户'
  return {
    nickName,
    avatarText: nickName.slice(0, 1),
    avatarUrl: user.avatarUrl || '',
    phone: String(user.phone || ''),
    college: user.college || ''
  }
}

Page({
  data: {
    statusBarHeight: 20,
    user: null,
    loggedIn: false,
    profileSub: '点击登录后同步数据',
    loadingProfile: false,
    recordCount: 0,
    version: APP_VERSION
  },

  onLoad() {
    this.setData({ statusBarHeight: getWindowInfo().statusBarHeight || 20 })
  },

  onShow() {
    this.refreshRecordCount()
    this.loadUser()
  },

  onPullDownRefresh() {
    this.loadUser(true)
      .then(() => this.refreshRecordCount())
      .catch(() => {})
      .finally(() => wx.stopPullDownRefresh())
  },

  refreshRecordCount() {
    this.setData({ recordCount: pickupHistory.readHistory().length })
  },

  readCache() {
    try {
      return normalizeUser(wx.getStorageSync(USER_STORAGE_KEY))
    } catch (error) {
      console.warn('读取用户信息失败', error)
      return null
    }
  },

  writeCache(user) {
    try {
      if (user) {
        wx.setStorageSync(USER_STORAGE_KEY, user)
      } else {
        wx.removeStorageSync(USER_STORAGE_KEY)
      }
    } catch (error) {
      console.warn('保存用户信息失败', error)
    }
    const app = getApp()
    if (app && app.globalData) {
      app.globalData.userInfo = user
    }
  },

  applyUser(user) {
    const loggedIn = !!user
    const phone = user ? user.phone : ''
    this.setData({
      user,
      loggedIn,
      profileSub: loggedIn
        ? (phone ? '已绑定 ' + maskPhone(phone) : '校园生活服务用户')
        : '点击登录后同步数据'
    })
  },

  loadUser(force) {
    if (!force) {
      const cached = this.readCache()
      if (cached) {
        this.applyUser(cached)
        return Promise.resolve(cached)
      }
    }
    if (this.data.loadingProfile) return Promise.resolve(this.data.user)
    this.setData({ loadingProfile: true })
    return cloudApi.callFunction('login', {})
      .then((res) => {
        const user = normalizeUser(res && res.data)
        this.writeCache(user)
        this.applyUser(user)
        return user
      })
      .catch((err) => {
        console.warn('[mine] 自动登录失败', err)
        this.applyUser(null)
        return null
      })
      .finally(() => this.setData({ loadingProfile: false }))
  },

  // 登录 / 编辑资料：跳转到登录页（支持修改昵称、手机号、头像）
  onTapProfile() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  onServiceTap(e) {
    const key = String(e.currentTarget.dataset.key || '')
    if (key === 'records') {
      wx.reLaunch({ url: '/pages/pickup/history/history' })
      return
    }
    if (key === 'favorites') {
      wx.navigateTo({ url: '/pages/pickup/favorites/favorites' })
      return
    }
    wx.showToast({ title: '该服务即将开放', icon: 'none' })
  },

  onMembership() {
    wx.navigateTo({ url: '/pages/membership/membership' })
  },

  onNotice() {
    wx.showToast({ title: '消息通知即将开放', icon: 'none' })
  },

  onGuide() {
    wx.navigateTo({ url: '/pages/guide/guide' })
  },

  onHelp() {
    wx.showModal({
      title: '帮助与反馈',
      content: '如遇取件码查询、登录或账号问题，请联系校园服务台或快递员协助处理。',
      showCancel: false,
      confirmText: '知道了'
    })
  },

  onPrivacy() {
    wx.showModal({
      title: '用户服务声明',
      content: '本小程序仅用于校园生活服务（取件码查询等）。查询记录仅保存在您的设备本地，云端不保存您的姓名与取件码等敏感信息。',
      showCancel: false,
      confirmText: '我知道了'
    })
  },

  onAbout() {
    wx.showModal({
      title: '关于我们',
      content: '校园生活服务小程序\n版本 ' + APP_VERSION + '\n为校园师生提供取件码查询、跑腿、打印等便捷服务。',
      showCancel: false,
      confirmText: '知道了'
    })
  },

  onClearRecords() {
    if (!this.data.recordCount) {
      wx.showToast({ title: '暂无查询记录', icon: 'none' })
      return
    }
    wx.showModal({
      title: '清除本机记录',
      content: '将清空本机保存的全部取件码查询记录，此操作不可恢复。',
      confirmText: '清除',
      cancelText: '取消',
      confirmColor: '#F04444',
      success: (res) => {
        if (!res.confirm) return
        pickupHistory.clearHistory()
        this.refreshRecordCount()
        wx.showToast({ title: '已清除', icon: 'success' })
      }
    })
  },

  onQueryTab() {
    wx.reLaunch({ url: '/pages/pickup/list/list' })
  },

  onRecordsTab() {
    wx.reLaunch({ url: '/pages/pickup/history/history' })
  },

})