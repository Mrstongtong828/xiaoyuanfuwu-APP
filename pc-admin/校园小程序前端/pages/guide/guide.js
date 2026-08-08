const cloudApi = require('../../utils/cloud.js')

const ACK_KEY = 'privacyGuideAck'
const FALLBACK_PREFIX = '广航北区菜鸟驿站'
const FALLBACK_GUIDE = {
  title: '关闭隐私号（号码保护）',
  intro: '淘宝 / 拼多多 / 抖音默认开启隐私号码，包裹上的手机号与您的真实手机号不一致，系统将无法匹配到您的包裹。请按以下步骤关闭后再查询：',
  platforms: [
    { name: '淘宝', steps: ['打开「手机淘宝」→ 我的 → 设置 → 隐私', '关闭「号码保护 / 隐私号码」'] },
    { name: '拼多多', steps: ['打开「拼多多」→ 个人中心 → 设置 → 隐私管理', '关闭「号码保护 / 收货手机号展示」相关开关'] },
    { name: '抖音', steps: ['打开「抖音」→ 我 → 右上角菜单 → 设置 → 隐私设置', '关闭「订单号码保护 / 隐私号码」'] }
  ],
  videoUrl: ''
}

function getWindowInfo() {
  try {
    return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
  } catch (error) {
    console.warn('获取窗口信息失败', error)
    return { statusBarHeight: 20 }
  }
}

Page({
  data: {
    statusBarHeight: 20,
    prefix: FALLBACK_PREFIX,
    guide: FALLBACK_GUIDE,
    building: '',
    room: '',
    standardAddress: '',
    loading: true
  },

  onLoad() {
    this.setData({ statusBarHeight: getWindowInfo().statusBarHeight || 20 })
    this.loadConfig()
  },

  loadConfig() {
    this.setData({ loading: true })
    return cloudApi.callFunction('app_config', { action: 'get', data: {} })
      .then((res) => {
        const data = res.data || {}
        this.setData({
          prefix: data.addressPrefix || FALLBACK_PREFIX,
          guide: Object.assign({}, FALLBACK_GUIDE, data.privacyGuide || {})
        })
        return data
      })
      .catch((err) => {
        console.warn('[guide] 配置加载失败，使用默认文案', err)
        this.setData({ prefix: FALLBACK_PREFIX, guide: FALLBACK_GUIDE })
        return null
      })
      .finally(() => this.setData({ loading: false }))
  },

  onBuildingInput(e) {
    this.setData({ building: String(e.detail.value || '').slice(0, 20) })
  },

  onRoomInput(e) {
    this.setData({ room: String(e.detail.value || '').slice(0, 20) })
  },

  // 生成标准地址：{站名前缀} {楼栋} {房间}
  onGenerate() {
    const building = this.data.building.trim()
    const room = this.data.room.trim()
    if (!building || !room) {
      wx.showToast({ title: '请填写楼栋与房间', icon: 'none' })
      return
    }
    const parts = [this.data.prefix, building, room].filter(Boolean)
    this.setData({ standardAddress: parts.join(' ') })
  },

  // 一键复制标准地址（去各大平台修改默认收货地址）
  onCopy() {
    let address = this.data.standardAddress.trim()
    if (!address) {
      const parts = [this.data.prefix, this.data.building.trim(), this.data.room.trim()].filter(Boolean)
      address = parts.join(' ')
      if (parts.length < 3) {
        wx.showToast({ title: '请先填写楼栋与房间', icon: 'none' })
        return
      }
      this.setData({ standardAddress: address })
    }
    wx.setClipboardData({
      data: address,
      success: () => {
        wx.showModal({
          title: '已复制',
          content: '标准地址已复制，请前往淘宝 / 拼多多 / 抖音修改默认收货地址，并关闭隐私号码。',
          showCancel: false,
          confirmText: '知道了'
        })
      }
    })
  },

  // 我已了解 -> 进入查询
  onStart() {
    try {
      wx.setStorageSync(ACK_KEY, 1)
    } catch (error) {
      console.warn('保存引导状态失败', error)
    }
    wx.reLaunch({ url: '/pages/pickup/list/list' })
  },

  onBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.reLaunch({ url: '/pages/pickup/list/list' })
    })
  }
})
