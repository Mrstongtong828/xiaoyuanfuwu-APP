const cloudApi = require('../../../utils/cloud.js')

Page({
  data: {
    statusBarHeight: 20,
    activeTab: 'pending',
    pendingList: [],
    pickedList: [],
    loading: false,
    toastVisible: false,
    toastMessage: ''
  },

  onLoad() {
    let windowInfo = {}
    try {
      windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    } catch (error) {
      console.warn('获取窗口信息失败', error)
    }
    this.setData({ statusBarHeight: windowInfo.statusBarHeight || 20 })
  },

  onShow() {
    this.loadFavorites()
  },

  onPullDownRefresh() {
    this.loadFavorites().finally(() => wx.stopPullDownRefresh())
  },

  loadFavorites() {
    if (this.data.loading) return Promise.resolve()
    this.setData({ loading: true })
    return cloudApi.callFunction('pickup', { action: 'favoriteList', data: {} })
      .then((res) => {
        const list = res.data.list || []
        this.setData({
          pendingList: list.filter((item) => item.status !== 'picked'),
          pickedList: list.filter((item) => item.status === 'picked')
        })
        return list
      })
      .catch((err) => {
        if (err.message && err.message.indexOf('登录') !== -1) {
          wx.showToast({ title: '请先登录后使用收藏', icon: 'none' })
        } else {
          wx.showToast({ title: err.message || '加载失败', icon: 'none' })
        }
        return []
      })
      .finally(() => this.setData({ loading: false }))
  },

  onSwitchTab(e) {
    this.setData({ activeTab: e.currentTarget.dataset.tab })
  },

  onSetStatus(e) {
    const { id, status } = e.currentTarget.dataset
    if (this.data.loading) return
    const label = status === 'picked' ? '标记已取' : '恢复待取'
    wx.showLoading({ title: label + '中', mask: true })
    cloudApi.callFunction('pickup', { action: 'favoriteSetStatus', data: { id, status } })
      .then((res) => {
        wx.hideLoading()
        this.showToast(res.message || label + '成功')
        this.loadFavorites()
      })
      .catch((err) => {
        wx.hideLoading()
        wx.showToast({ title: err.message || '操作失败', icon: 'none' })
      })
  },

  onCopyCode(e) {
    const code = e.currentTarget.dataset.code
    if (!code) return
    wx.setClipboardData({
      data: code,
      success: () => this.showToast('取件码已复制')
    })
  },

  onBack() {
    wx.navigateBack({ delta: 1 })
  },

  showToast(message) {
    this.setData({ toastVisible: true, toastMessage: message })
    setTimeout(() => this.setData({ toastVisible: false }), 1800)
  },

  onQueryTab() {
    wx.reLaunch({ url: '/pages/pickup/list/list' })
  },

  onRecordsTab() {
    wx.reLaunch({ url: '/pages/pickup/history/history' })
  },

  onMineTab() {
    wx.reLaunch({ url: '/pages/mine/mine/mine' })
  }
})
