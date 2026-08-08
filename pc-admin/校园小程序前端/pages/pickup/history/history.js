const pickupHistory = require('../../../utils/pickupHistory.js')

Page({
  data: {
    statusBarHeight: 20,
    records: []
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
    this.refreshRecords()
  },

  refreshRecords() {
    this.setData({ records: pickupHistory.readHistory() })
  },

  onBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.reLaunch({ url: '/pages/pickup/list/list' })
    })
  },

  onRequery(e) {
    const type = String(e.currentTarget.dataset.type || 'suffix')
    const key = String(e.currentTarget.dataset.key || '')
    if (type === 'mailNo') {
      if (!/^[A-Za-z0-9-]{6,40}$/.test(key)) return
      wx.reLaunch({ url: `/pages/pickup/list/list?mailNo=${encodeURIComponent(key)}` })
      return
    }
    if (!/^\d{4}$/.test(key)) return
    wx.reLaunch({ url: `/pages/pickup/list/list?phoneSuffix=${key}` })
  },

  onDelete(e) {
    const id = String(e.currentTarget.dataset.id || '')
    wx.showModal({
      title: '删除记录',
      content: '仅删除本机上的这条查询记录，确定继续吗？',
      confirmText: '删除',
      cancelText: '取消',
      confirmColor: '#F04444',
      success: (response) => {
        if (!response.confirm) return
        this.setData({ records: pickupHistory.removeHistory(id) })
        wx.showToast({ title: '记录已删除', icon: 'success' })
      }
    })
  },

  onClearAll() {
    if (!this.data.records.length) return
    wx.showModal({
      title: '清空记录',
      content: '将清空本机上的全部查询记录，此操作不可恢复。',
      confirmText: '清空',
      cancelText: '取消',
      confirmColor: '#F04444',
      success: (response) => {
        if (!response.confirm) return
        pickupHistory.clearHistory()
        this.setData({ records: [] })
        wx.showToast({ title: '记录已清空', icon: 'success' })
      }
    })
  },

  onQueryTab() {
    this.onBack()
  },

  onMine() {
    wx.reLaunch({ url: '/pages/mine/mine/mine' })
  }
})
