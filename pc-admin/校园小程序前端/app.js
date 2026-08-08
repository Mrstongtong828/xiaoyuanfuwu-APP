// app.js
App({
  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力')
    } else {
      wx.cloud.init({
        env: 'cloudbase-d8gtw42z6fee2ec90',
        traceUser: true,
      })
    }

    // 获取系统信息
    try {
      const res = wx.getSystemInfoSync()
      this.globalData.systemInfo = res
    } catch (e) {
      console.error('获取系统信息失败', e)
    }
  },
  globalData: {
    systemInfo: null,
    userInfo: null
  }
})
