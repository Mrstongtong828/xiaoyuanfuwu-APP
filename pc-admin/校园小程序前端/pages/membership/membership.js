const cloudApi = require('../../utils/cloud.js')

const USER_STORAGE_KEY = 'mineUserInfo'
const STATUS_TEXT = { pending: '待审核', approved: '已开通', rejected: '已拒绝' }

function getWindowInfo() {
  try {
    return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
  } catch (error) {
    console.warn('获取窗口信息失败', error)
    return { statusBarHeight: 20 }
  }
}

function formatDate(value) {
  if (!value) return ''
  let t = null
  if (value && typeof value === 'object' && value.$date) t = new Date(value.$date)
  else t = new Date(value)
  if (isNaN(t.getTime())) return String(value || '')
  const pad = (n) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`
}

Page({
  data: {
    statusBarHeight: 20,
    loading: false,
    status: {
      needLogin: true,
      isVip: false,
      vipExpireAt: '',
      freeQuotaTotal: 0,
      freeQuotaUsed: 0,
      freeQuotaRemaining: 0
    },
    config: { qrCodeUrl: '', contactText: '', notice: '' },
    plans: [],
    selectedPlanId: '',
    planIndex: 0,
    selectedPlan: null,
    quotaPercent: 0,
    orders: [],
    phone: '',
    remark: '',
    submitting: false
  },

  onLoad() {
    this.setData({ statusBarHeight: getWindowInfo().statusBarHeight || 20 })
    this.prefillPhone()
  },

  onShow() {
    this.loadAll()
  },

  onPullDownRefresh() {
    this.loadAll().finally(() => wx.stopPullDownRefresh())
  },

  prefillPhone() {
    let cached = null
    try {
      cached = wx.getStorageSync(USER_STORAGE_KEY)
    } catch (error) {
      console.warn('读取用户缓存失败', error)
    }
    if (cached && cached.phone) {
      this.setData({ phone: String(cached.phone).slice(0, 11) })
    }
  },

  loadAll() {
    if (this.data.loading) return Promise.resolve()
    this.setData({ loading: true })
    return Promise.all([
      cloudApi.callFunction('membership', { action: 'getConfig', data: {} }).catch(() => null),
      cloudApi.callFunction('membership', { action: 'getMyStatus', data: {} }).catch(() => null),
      cloudApi.callFunction('membership', { action: 'myOrders', data: {} }).catch(() => null)
    ]).then(([cfgRes, statusRes, orderRes]) => {
      const cfg = (cfgRes && cfgRes.data) || {}
      const plans = Array.isArray(cfg.plans) ? cfg.plans : []
      const config = {
        qrCodeUrl: cfg.qrCodeUrl || '',
        contactText: cfg.contactText || '',
        notice: cfg.notice || ''
      }
      const statusData = (statusRes && statusRes.data) || {}
      const status = {
        needLogin: statusData.needLogin !== false,
        isVip: !!statusData.isVip,
        vipExpireAt: statusData.isVip ? formatDate(statusData.vipExpireAt) : '',
        freeQuotaTotal: Number(statusData.freeQuotaTotal) || 0,
        freeQuotaUsed: Number(statusData.freeQuotaUsed) || 0,
        freeQuotaRemaining: Number(statusData.freeQuotaRemaining) || 0
      }
      const orders = ((orderRes && orderRes.data && orderRes.data.list) || []).map((o) => ({
        _id: o._id,
        orderNo: o.orderNo || '',
        planName: o.planName || '',
        amount: Number(o.amount) || 0,
        status: o.status || 'pending',
        statusText: STATUS_TEXT[o.status] || o.status,
        adminNote: o.adminNote || '',
        createdAtText: formatDate(o.createdAt),
        vipExpireAtText: formatDate(o.vipExpireAt)
      }))

      // 保持已选套餐；未选则默认第一个
      let planIndex = plans.findIndex((p) => p.id === this.data.selectedPlanId)
      if (planIndex < 0) planIndex = plans.length ? 0 : -1
      const selectedPlan = planIndex >= 0 ? plans[planIndex] : null

      this.setData({
        config,
        plans,
        planIndex: planIndex >= 0 ? planIndex : 0,
        selectedPlanId: selectedPlan ? selectedPlan.id : '',
        selectedPlan,
        status,
        orders,
        quotaPercent: this.computeQuotaPercent(status)
      })
    }).catch((err) => {
      console.warn('[membership] 加载失败', err)
      wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' })
    }).finally(() => this.setData({ loading: false }))
  },

  computeQuotaPercent(status) {
    if (!status || !status.freeQuotaTotal) return 0
    const percent = (status.freeQuotaUsed / status.freeQuotaTotal) * 100
    return Math.min(100, Math.max(0, Math.round(percent)))
  },

  onSelectPlan(e) {
    const id = String(e.currentTarget.dataset.id || '')
    const index = this.data.plans.findIndex((p) => p.id === id)
    if (index < 0) return
    this.setData({ planIndex: index, selectedPlanId: id, selectedPlan: this.data.plans[index] })
  },

  onPlanPicker(e) {
    const index = Number(e.detail.value)
    const plan = this.data.plans[index]
    if (!plan) return
    this.setData({ planIndex: index, selectedPlanId: plan.id, selectedPlan: plan })
  },

  onPhoneInput(e) {
    const raw = String(e.detail.value || '').replace(/\D/g, '')
    this.setData({ phone: raw.slice(0, 11) })
  },

  onRemarkInput(e) {
    this.setData({ remark: String(e.detail.value || '').slice(0, 100) })
  },

  onSubmit() {
    const plan = this.data.selectedPlan
    if (!plan) {
      wx.showToast({ title: '请先选择套餐', icon: 'none' })
      return
    }
    const phone = this.data.phone.trim()
    if (!/^1\d{10}$/.test(phone)) {
      wx.showToast({ title: '请填写正确的11位手机号（用于核对转账备注）', icon: 'none' })
      return
    }
    if (this.data.submitting) return
    this.setData({ submitting: true })
    wx.showLoading({ title: '提交中', mask: true })
    cloudApi.callFunction('membership', {
      action: 'submitOrder',
      data: { planId: plan.id, phone, remark: this.data.remark }
    }).then((res) => {
      wx.hideLoading()
      this.setData({ remark: '' })
      wx.showModal({
        title: '提交成功',
        content: (res && res.message) || '充值审核单已提交，请等待后台核对后开通会员',
        showCancel: false,
        confirmText: '知道了'
      })
      this.loadAll()
    }).catch((err) => {
      wx.hideLoading()
      wx.showToast({ title: (err && err.message) || '提交失败', icon: 'none' })
    }).finally(() => this.setData({ submitting: false }))
  },

  onLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  onBack() {
    wx.navigateBack({ delta: 1 })
  }
})
