const cloudApi = require('../../../utils/cloud.js')

const RESULT_STORAGE_KEY = 'pickupQueryResult'


// 运单号脱敏展示（如 SF1234567890 → SF12****7890）
function maskMailNo(mailNo) {
  const value = String(mailNo || '').trim()
  if (!value) return ''
  if (value.length <= 8) return value
  return value.slice(0, 4) + '****' + value.slice(-4)
}

Page({
  data: {
    phoneSuffix: '',
    queryTime: '',
    expiresAt: 0,
    remainingLabel: '03:00',
    results: [],
    statusBarHeight: 20,
    loaded: false,

    toastVisible: false,
    toastMessage: '',
    queryType: 'suffix',
    queryKeyLabel: '',
    multiResult: false,
    favoriteLoadingId: ''
  },

  onLoad() {
    let windowInfo = {}
    try {
      windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    } catch (error) {
      console.warn('获取窗口信息失败', error)
    }
    const session = wx.getStorageSync(RESULT_STORAGE_KEY)
    if (!session || !Array.isArray(session.results) || !session.results.length) {
      wx.showToast({ title: '查询结果已失效', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 600)
      return
    }

    const queryType = session.queryType === 'mailNo' ? 'mailNo' : 'suffix'
    const queryKey = queryType === 'mailNo'
      ? String(session.mailNo || '').trim()
      : String(session.phoneSuffix || '')
    const queryKeyLabel = queryType === 'mailNo'
      ? (queryKey ? '运单号 ' + maskMailNo(queryKey) : '运单号')
      : (queryKey ? '运单号尾号 ' + queryKey : '')
    this.setData({
      statusBarHeight: windowInfo.statusBarHeight || 20,
      phoneSuffix: session.phoneSuffix,
      queryTime: session.queryTime,
      expiresAt: session.expiresAt,
      results: session.results.map((item) => ({ ...item, isFavorited: !!item.isFavorited })),
      loaded: true,

      queryType,
      queryKeyLabel,
      multiResult: (session.results || []).length > 1,
      matchLabel: session.matchReason === 'phone' ? '已通过手机号匹配' : (session.matchReason === 'address' ? '已通过宿舍号匹配' : '')
    })
    this.updateCountdown()
    this.startCountdown()
  },

  onUnload() {
    this.stopCountdown()
    clearTimeout(this.toastTimer)
    wx.removeStorageSync(RESULT_STORAGE_KEY)
  },

  startCountdown() {
    this.stopCountdown()
    this.countdownTimer = setInterval(() => this.updateCountdown(), 1000)
  },

  stopCountdown() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer)
      this.countdownTimer = null
    }
  },

  updateCountdown() {
    const remaining = Math.max(0, this.data.expiresAt - Date.now())
    const totalSeconds = Math.ceil(remaining / 1000)
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60
    this.setData({ remainingLabel: String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0') })
    if (remaining <= 0 && this.data.loaded) {
      this.stopCountdown()
      wx.removeStorageSync(RESULT_STORAGE_KEY)
      this.setData({ loaded: false, results: [] })
      wx.showToast({ title: '查询结果已自动清空', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
    }
  },

  onBack() {
    wx.navigateBack({ delta: 1 })
  },

  onRetry() {
    this.stopCountdown()
    wx.removeStorageSync(RESULT_STORAGE_KEY)
    wx.navigateBack({ delta: 1 })
  },

  // 收藏当前包裹到本人账号（云函数按 OPENID 归属，客户端无需登录态）
  onFavorite(e) {
    const id = e.currentTarget.dataset.id
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.results[index]
    if (!id || !item || this.data.favoriteLoadingId) return
    if (item.isFavorited) {
      this.showToast('已在我的收藏中')
      return
    }
    this.setData({ favoriteLoadingId: id })
    wx.showLoading({ title: '收藏中', mask: true })
    cloudApi.callFunction('pickup', { action: 'favoriteAdd', data: { id } })
      .then((res) => {
        wx.hideLoading()
        this.setData({
          [`results[${index}].isFavorited`]: true,
          [`results[${index}].favoriteId`]: res.data && res.data.id ? res.data.id : '',
          favoriteLoadingId: ''
        })
        this.showToast(res.message || '已加入我的收藏')
      })
      .catch((err) => {
        wx.hideLoading()
        this.setData({ favoriteLoadingId: '' })
        wx.showToast({ title: err.message || '收藏失败', icon: 'none' })
      })
  },

  onCopyCode(e) {
    const code = e.currentTarget.dataset.code
    wx.setClipboardData({
      data: code,
      success: () => {
        this.showToast('取件码已复制')
      }
    })
  },

  showToast(message) {
    clearTimeout(this.toastTimer)
    this.setData({ toastVisible: true, toastMessage: message })
    this.toastTimer = setTimeout(() => this.setData({ toastVisible: false }), 1800)
  },

  onRecords() {
    this.stopCountdown()
    wx.removeStorageSync(RESULT_STORAGE_KEY)
    wx.redirectTo({ url: '/pages/pickup/history/history' })
  },

  onMine() {
    wx.reLaunch({ url: '/pages/mine/mine/mine' })
  }
})


