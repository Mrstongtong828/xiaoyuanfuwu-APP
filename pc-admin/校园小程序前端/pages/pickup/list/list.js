const cloudApi = require('../../../utils/cloud.js')
const pickupHistory = require('../../../utils/pickupHistory.js')

const RESULT_STORAGE_KEY = 'pickupQueryResult'
const RESULT_TTL_MS = 3 * 60 * 1000
// 清理任务结果通知的订阅消息模板 ID（微信公众平台 → 订阅消息 申请后填入，需与云函数
// 环境变量 CAINIAO_CLEAN_TEMPLATE_ID 保持一致；留空则不在页面展示“开启清理通知”入口）
const CLEAN_NOTIFY_TEMPLATE_ID = ''
const CLEAN_NOTIFY_ENABLED_KEY = 'pickupCleanNotifyEnabled'

Page({
  data: {
    queryMode: 'suffix',
    phoneSuffix: '',
    mailNo: '',
    loading: false,
    inputFocused: false,
    statusBarHeight: 20,
    cleanNotifyVisible: false,
    cleanNotifyEnabled: false
  },

  onLoad(options) {
    let windowInfo = {}
    try {
      windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    } catch (error) {
      console.warn('获取窗口信息失败', error)
    }
    const phoneSuffix = String((options && options.phoneSuffix) || '')
    const mailNo = String((options && options.mailNo) || '').trim()
    const queryMode = mailNo ? 'mailNo' : 'suffix'
    this.setData({
      statusBarHeight: windowInfo.statusBarHeight || 20,
      queryMode,
      phoneSuffix: /^\d{4}$/.test(phoneSuffix) ? phoneSuffix : '',
      mailNo: queryMode === 'mailNo' ? mailNo.slice(0, 40) : '',
      cleanNotifyVisible: !!CLEAN_NOTIFY_TEMPLATE_ID,
      cleanNotifyEnabled: !!wx.getStorageSync(CLEAN_NOTIFY_ENABLED_KEY)
    })
  },

  onInput(e) {
    const raw = String(e.detail.value || '')
    if (this.data.queryMode === 'mailNo') {
      const value = raw.replace(/\s/g, '').toUpperCase().slice(0, 40)
      this.setData({ mailNo: value })
    } else {
      const value = raw.replace(/\D/g, '').slice(0, 4)
      this.setData({ phoneSuffix: value })
    }
  },

  onSwitchMode(e) {
    const mode = String(e.currentTarget.dataset.mode || '')
    if (mode !== 'suffix' && mode !== 'mailNo') return
    if (mode === this.data.queryMode) return
    this.setData({ queryMode: mode, inputFocused: false })
  },

  onInputFocus() {
    this.setData({ inputFocused: true })
  },

  onInputBlur() {
    this.setData({ inputFocused: false })
  },

  // 开启清理通知（订阅消息授权，一次性订阅：每次授权可接收一次提醒）
  onEnableNotify() {
    if (!CLEAN_NOTIFY_TEMPLATE_ID) {
      wx.showToast({ title: '未配置通知模板', icon: 'none' })
      return
    }
    wx.requestSubscribeMessage({
      tmplIds: [CLEAN_NOTIFY_TEMPLATE_ID],
      success: (res) => {
        const state = res[CLEAN_NOTIFY_TEMPLATE_ID]
        if (state === 'accept') {
          wx.setStorageSync(CLEAN_NOTIFY_ENABLED_KEY, true)
          this.setData({ cleanNotifyEnabled: true })
          wx.showToast({ title: '已开启清理通知', icon: 'success' })
        } else if (state === 'reject') {
          wx.showToast({ title: '已拒绝，可在设置中重新开启', icon: 'none' })
        } else {
          wx.showToast({ title: '订阅失败，请重试', icon: 'none' })
        }
      },
      fail: (err) => {
        console.error('[pickup] 订阅消息失败:', err)
        wx.showToast({ title: '订阅失败', icon: 'none' })
      }
    })
  },

  async onQuery() {
    const { queryMode } = this.data
    const phoneSuffix = this.data.phoneSuffix.trim()
    const mailNo = this.data.mailNo.trim()
    const validSuffix = /^\d{4}$/.test(phoneSuffix)
    const validMailNo = /^[A-Za-z0-9-]{6,40}$/.test(mailNo)

    if (queryMode === 'mailNo') {
      if (!validMailNo) {
        wx.showToast({ title: '请输入正确的运单号', icon: 'none' })
        return
      }
    } else if (!validSuffix) {
      wx.showToast({ title: '请输入4位运单号尾号', icon: 'none' })
      return
    }

    this.setData({ loading: true })
    try {
      const isMailNoMode = queryMode === 'mailNo'
      const queryData = isMailNoMode ? { mailNo } : { mailNoSuffix: phoneSuffix }
      const response = await cloudApi.callFunction('pickup', {
        action: isMailNoMode ? 'cainiaoQuery' : 'queryByMailNoSuffix',
        data: queryData
      })
      const responseData = response.data || {}
      const source = responseData.source || 'local'
      // 双重匹配：未绑定身份不下发取件码，引导去绑定
      if (responseData.needBinding) {
        wx.showModal({
          title: '需要先绑定身份',
          content: '为防止他人冒用尾号乱查，请先绑定手机号与宿舍号（标准地址）后再查询。',
          confirmText: '去绑定',
          cancelText: '取消',
          success: (res) => {
            if (res.confirm) wx.navigateTo({ url: '/pages/login/login' })
          }
        })
        return
      }
      const results = (responseData.list || []).map((item, index) => {
        const desensitizedName = item.recipientName || item.desensitizedName || '**'
        return {
          _id: item._id,
          desensitizedName,
          pickupCode: item.pickupCode,
          expressCompany: item.expressCompany || '快递包裹',
          lockerLocation: item.lockerLocation || '待分配柜位',
          storedAt: this.formatStoredTime(item.createTime),
          shelfNo: item.shelfNo || '',
          mailNoSuffix: item.mailNoSuffix || (isMailNoMode ? String(mailNo).slice(-4) : phoneSuffix),
          maskedPhone: '*** **** ' + this.data.phoneSuffix,
          avatarText: desensitizedName.slice(0, 1),
          avatarTone: index % 3,
          matchReason: item.matchReason || ''
        }
      })

      if (!results.length) {
        const tip = responseData.matchMode === 'none'
          ? '未查询到与您身份匹配的包裹（仅显示手机号/宿舍号一致的包裹）'
          : (responseData.configured
            ? (source === 'cainiao-empty' ? '菜鸟实时查询暂无待取件包裹' : '未找到相关取件信息')
            : '暂未查询到取件信息，请稍后再试')
        wx.showToast({ title: tip, icon: 'none' })
        return
      }

      const queriedAt = Date.now()
      const queryTime = this.formatTime(queriedAt)
      const queryType = queryMode === 'mailNo' ? 'mailNo' : 'suffix'
      const queryKey = queryType === 'mailNo' ? mailNo : phoneSuffix
      pickupHistory.addHistory({
        id: `${queriedAt}_${queryType}_${queryKey}`,
        phoneSuffix: queryType === 'suffix' ? phoneSuffix : '',
        mailNo: queryType === 'mailNo' ? mailNo : '',
        queryTime,
        resultCount: results.length,
        timestamp: queriedAt
      })
      wx.setStorageSync(RESULT_STORAGE_KEY, {
        phoneSuffix: queryType === 'suffix' ? phoneSuffix : '',
        mailNo: queryType === 'mailNo' ? mailNo : '',
        queryType,
        queryTime,
        expiresAt: queriedAt + RESULT_TTL_MS,
        results,
        source,
        sourceError: responseData.error || '',
        configured: !!responseData.configured,
        matchMode: responseData.matchMode || '',
        matchReason: (results[0] && results[0].matchReason) || ''
      })

      wx.navigateTo({
        url: '/pages/pickup/result/result',
        fail: () => {
          wx.removeStorageSync(RESULT_STORAGE_KEY)
          wx.showToast({ title: '结果页打开失败', icon: 'none' })
        }
      })
    } catch (error) {
      wx.showToast({ title: error.message || '查询失败', icon: 'none' })
    } finally {
      this.setData({ loading: false })
    }
  },

  desensitizeName(name) {
    if (!name) return '**'
    if (name.length === 1) return name
    if (name.length === 2) return name[0] + '*'
    return name[0] + '*' + name.slice(-1)
  },

  formatTime(timestamp) {
    const date = new Date(timestamp)
    const pad = (value) => String(value).padStart(2, '0')
    return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') +
      ' ' + [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join(':')
  },

  formatStoredTime(value) {
    if (!value) return '待更新'
    if (value.$date) return this.formatTime(value.$date)
    return this.formatTime(value)
  },

  onHelp() {
    wx.showModal({
      title: '忘记运单号',
      content: '请联系快递员或服务台，提供收件信息协助查询。',
      showCancel: false,
      confirmText: '知道了'
    })
  },

  onTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab === 'records') {
      wx.navigateTo({ url: '/pages/pickup/history/history' })
    } else if (tab === 'mine') {
      wx.reLaunch({ url: '/pages/mine/mine/mine' })
    }
  }
})


