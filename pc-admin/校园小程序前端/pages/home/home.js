const REDIRECT_DELAY_MS = 1700

Page({
  onLoad() {
    // 开场动画播放完成后进入取件查询页；
    // 首次使用（未确认隐私号教程）先进新手引导页（必看）
    this.redirectTimer = setTimeout(() => {
      let ack = false
      try {
        ack = !!wx.getStorageSync('privacyGuideAck')
      } catch (error) {
        console.warn('读取引导状态失败', error)
      }
      wx.reLaunch({
        url: ack ? '/pages/pickup/list/list' : '/pages/guide/guide'
      })
    }, REDIRECT_DELAY_MS)
  },

  onUnload() {
    if (this.redirectTimer) {
      clearTimeout(this.redirectTimer)
      this.redirectTimer = null
    }
  }
})
