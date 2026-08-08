const cloudApi = require('../../utils/cloud.js')

const USER_STORAGE_KEY = 'mineUserInfo'
const PHONE_PATTERN = /^1\d{10}$/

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
    avatarUrl: '',
    avatarText: '微',
    nickName: '',
    phone: '',
    standardAddress: '',
    building: '',
    room: '',
    addressPrefix: '广航北区菜鸟驿站',
    uploading: false,
    submitting: false
  },

  onLoad() {
    this.setData({ statusBarHeight: getWindowInfo().statusBarHeight || 20 })
    this.prefill()
    this.loadAddressPrefix()
  },

  // 拉取标准地址前缀（新手引导配置），失败用默认值
  loadAddressPrefix() {
    cloudApi.callFunction('app_config', { action: 'get', data: {} })
      .then((res) => {
        const prefix = res.data && res.data.addressPrefix
        if (prefix) this.setData({ addressPrefix: prefix })
      })
      .catch(() => {})
  },

  // 预填本机缓存的资料（编辑场景）
  prefill() {
    let cached = null
    try {
      cached = wx.getStorageSync(USER_STORAGE_KEY)
    } catch (error) {
      console.warn('读取用户缓存失败', error)
    }
    if (!cached) return
    const nickName = cached.nickName && cached.nickName !== '微信用户' ? cached.nickName : ''
    this.setData({
      avatarUrl: cached.avatarUrl || '',
      avatarText: nickName ? nickName.slice(0, 1) : '微',
      nickName,
      phone: String(cached.phone || ''),
      standardAddress: String(cached.standardAddress || '')
    })
  },

  onBack() {
    wx.navigateBack({ delta: 1 })
  },

  onNicknameInput(e) {
    const nickName = String(e.detail.value || '').slice(0, 16)
    this.setData({ nickName, avatarText: nickName ? nickName.slice(0, 1) : '微' })
  },

  onPhoneInput(e) {
    const raw = String(e.detail.value || '').replace(/\D/g, '')
    this.setData({ phone: raw.slice(0, 11) })
  },

  onStandardAddressInput(e) {
    this.setData({ standardAddress: String(e.detail.value || '').slice(0, 60) })
  },

  onBuildingInput(e) {
    this.setData({ building: String(e.detail.value || '').slice(0, 20) })
  },

  onRoomInput(e) {
    this.setData({ room: String(e.detail.value || '').slice(0, 20) })
  },

  // 生成标准地址：{站名前缀} {楼栋} {房间}
  onGenerateStandardAddress() {
    const building = this.data.building.trim()
    const room = this.data.room.trim()
    if (!building || !room) {
      wx.showToast({ title: '请填写楼栋与房间', icon: 'none' })
      return
    }
    const address = [this.data.addressPrefix, building, room].filter(Boolean).join(' ')
    this.setData({ standardAddress: address })
    wx.showToast({ title: '已生成，可一键复制', icon: 'success' })
  },

  // 一键复制标准地址（去各大平台修改默认收货地址）
  onCopyStandardAddress() {
    let address = this.data.standardAddress.trim()
    if (!address) {
      address = [this.data.addressPrefix, this.data.building.trim(), this.data.room.trim()].filter(Boolean).join(' ')
      if (!this.data.building.trim() || !this.data.room.trim()) {
        wx.showToast({ title: '请先填写楼栋与房间', icon: 'none' })
        return
      }
      this.setData({ standardAddress: address })
    }
    wx.setClipboardData({
      data: address,
      success: () => wx.showToast({ title: '已复制，请到各平台修改收货地址', icon: 'none', duration: 2000 })
    })
  },

  chooseAvatar() {
    if (this.data.uploading) return
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath
        if (!tempFilePath) return
        this.uploadAvatar(tempFilePath)
      }
    })
  },

  async uploadAvatar(tempFilePath) {
    this.setData({ uploading: true })
    wx.showLoading({ title: '上传中', mask: true })
    try {
      const extMatch = tempFilePath.match(/\.(\w+)$/)
      const ext = (extMatch && extMatch[1]) || 'png'
      const cloudPath = 'avatars/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext
      const upload = await cloudApi.uploadFile(cloudPath, tempFilePath)
      this.setData({ avatarUrl: upload.fileID })
      wx.hideLoading()
      wx.showToast({ title: '头像已更新', icon: 'success' })
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '头像上传失败', icon: 'none' })
    } finally {
      this.setData({ uploading: false })
    }
  },

  async onSubmit() {
    const nickName = this.data.nickName.trim()
    const phone = this.data.phone.trim()
    const standardAddress = this.data.standardAddress.trim()

    if (!nickName) {
      wx.showToast({ title: '请输入昵称', icon: 'none' })
      return
    }
    if (!PHONE_PATTERN.test(phone)) {
      wx.showToast({ title: '请输入正确的11位手机号', icon: 'none' })
      return
    }
    if (!standardAddress) {
      wx.showToast({ title: '请填写宿舍号/标准地址', icon: 'none' })
      return
    }
    if (this.data.submitting) return

    this.setData({ submitting: true })
    wx.showLoading({ title: '登录中', mask: true })
    try {
      const res = await cloudApi.callFunction('login', {
        profile: { nickName, phone, standardAddress, avatarUrl: this.data.avatarUrl }
      })
      const user = res.data || {}
      const finalNickName = user.nickName || nickName
      const normalized = {
        nickName: finalNickName,
        avatarText: finalNickName.slice(0, 1),
        avatarUrl: user.avatarUrl || this.data.avatarUrl,
        phone: user.phone || phone,
        standardAddress: user.standardAddress || standardAddress,
        college: user.college || ''
      }
      try {
        wx.setStorageSync(USER_STORAGE_KEY, normalized)
      } catch (error) {
        console.warn('保存用户缓存失败', error)
      }
      const app = getApp()
      if (app && app.globalData) {
        app.globalData.userInfo = normalized
      }
      wx.hideLoading()
      wx.showToast({ title: '登录成功', icon: 'success', duration: 1500 })
      setTimeout(() => wx.navigateBack({ delta: 1 }), 1000)
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: (err && err.message) || '登录失败', icon: 'none', duration: 2000 })
    } finally {
      this.setData({ submitting: false })
    }
  }
})
