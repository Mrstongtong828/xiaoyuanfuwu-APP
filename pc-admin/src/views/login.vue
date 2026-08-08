<template>
  <div class="login-page">
    <!-- 左侧宣传面板 -->
    <div class="login-hero">
      <div class="hero-top">
        <div class="brand">
          <div class="brand-icon">
            <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="4" y="6" width="40" height="36" rx="4" fill="currentColor" opacity="0.15"/>
              <path d="M8 14h32M8 22h32M8 30h20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
              <rect x="18" y="30" width="12" height="10" rx="2" fill="currentColor"/>
              <path d="M12 10l6-3 6 3M24 10l6-3 6 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </div>
          <div class="brand-text">
            <h1>校园生活服务</h1>
            <span class="brand-tag">管理后台</span>
          </div>
        </div>
      </div>

      <div class="hero-center">
        <h2 class="hero-title">
          连接校园<span class="highlight">生活</span><br/>
          让<span class="highlight">服务</span>触手可及
        </h2>
        <div class="hero-accent"></div>
        <p class="hero-subtitle">让二手交易、跑腿取件、打印服务更便捷高效</p>

        <div class="feature-grid">
          <div class="feature-item">
            <div class="feature-icon feature-icon--coral">
              <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M3 7h18l-2 12H5L3 7z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
                <path d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
                <circle cx="9" cy="13" r="1" fill="currentColor"/>
                <circle cx="15" cy="13" r="1" fill="currentColor"/>
              </svg>
            </div>
            <div class="feature-text">
              <h3>二手交易</h3>
              <p>安全保障，闲置物品快速流转</p>
            </div>
          </div>

          <div class="feature-item">
            <div class="feature-icon feature-icon--sage">
              <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="7" r="3" stroke="currentColor" stroke-width="1.8"/>
                <path d="M6 21v-2a4 4 0 014-4h4a4 4 0 014 4v2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <path d="M18 10l2 2-2 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <div class="feature-text">
              <h3>跑腿取件</h3>
              <p>代买代送，代取代办</p>
            </div>
          </div>

          <div class="feature-item">
            <div class="feature-icon feature-icon--sand">
              <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="4" y="4" width="16" height="12" rx="2" stroke="currentColor" stroke-width="1.8"/>
                <path d="M8 20h8M12 16v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <path d="M8 8h8M8 11h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              </svg>
            </div>
            <div class="feature-text">
              <h3>打印服务</h3>
              <p>随时可用，在线提交、快速打印</p>
            </div>
          </div>

          <div class="feature-item">
            <div class="feature-icon feature-icon--sky">
              <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M3 3v18h18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <path d="M7 15l3-4 3 3 4-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="7" cy="15" r="1.5" fill="currentColor"/>
                <circle cx="14" cy="12" r="1.5" fill="currentColor"/>
              </svg>
            </div>
            <div class="feature-text">
              <h3>数据管理</h3>
              <p>一目了然，订单数据实时统计</p>
            </div>
          </div>
        </div>
      </div>

      <div class="hero-footer">
        <p>© 2026 校园生活服务管理后台 版权所有</p>
        <p>建议使用 Chrome / Edge / Firefox 等现代浏览器访问</p>
      </div>
    </div>

    <!-- 右侧扫码登录面板 -->
    <div class="login-main">
      <div class="login-card">
        <header class="login-header">
          <h2>欢迎登录</h2>
          <p>请使用微信扫一扫登录</p>
        </header>

        <!-- 扫码区域 -->
        <div class="scan-area">
          <!-- 加载中 -->
          <div v-if="scanLoading" class="scan-loading">
            <el-icon class="spin-icon" :size="32"><Loading /></el-icon>
            <p>正在生成二维码...</p>
          </div>

          <!-- 扫码二维码 -->
          <template v-else-if="scanUrl && scanStatus === 'pending'">
            <div class="qr-wrapper">
              <img :src="qrCodeUrl" alt="微信扫码登录" class="qr-image" />
            </div>
            <p class="scan-tip">请使用微信扫描二维码登录</p>
            <p class="scan-countdown">二维码将在 {{ countdown }} 秒后过期</p>
          </template>

          <!-- 已扫描待确认 -->
          <template v-else-if="scanStatus === 'scanned'">
            <div class="scan-success">
              <div class="success-icon">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M12 2L4 7v6c0 5.5 3.8 10.7 8 12 4.2-1.3 8-6.5 8-12V7l-8-5z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
                </svg>
              </div>
              <p class="success-text">扫码成功</p>
              <p class="success-hint">请在微信中确认登录</p>
            </div>
          </template>

          <!-- 登录成功 -->
          <template v-else-if="scanStatus === 'confirmed'">
            <div class="login-success">
              <div class="check-icon">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
              <p class="success-text">登录成功</p>
              <p class="success-hint">正在跳转...</p>
            </div>
          </template>

          <!-- 失败状态 -->
          <template v-else-if="scanStatus === 'expired' || scanStatus === 'cancelled'">
            <div class="scan-expired">
              <div class="expired-icon">
                <svg viewBox="0 0 24 24" fill="none">
                  <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/>
                  <path d="M8 12h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                </svg>
              </div>
              <p class="expired-text">二维码已失效</p>
              <button class="refresh-btn" @click="refreshScan">重新获取二维码</button>
            </div>
          </template>

          <!-- 错误状态 -->
          <template v-else-if="scanError">
            <div class="scan-error">
              <p class="error-text">{{ scanError }}</p>
              <button class="refresh-btn" @click="refreshScan">重试</button>
            </div>
          </template>

          <!-- 兜底状态 -->
          <template v-else>
            <div class="scan-loading">
              <el-icon class="spin-icon" :size="24"><Loading /></el-icon>
              <p>加载中...</p>
            </div>
          </template>
        </div>

        <!-- 其他登录方式 -->
        <div class="alternate-login">
          <div class="alternate-title"><span>管理员入口</span></div>
          <button type="button" class="admin-login" @click="showAdminLogin = true">
            <el-icon><User /></el-icon>
            账号密码登录
          </button>
        </div>
      </div>

      <!-- 管理员登录弹窗 -->
      <el-dialog
        v-model="showAdminLogin"
        title="管理员登录"
        width="400px"
        :close-on-click-modal="false"
      >
        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          label-position="top"
          size="large"
          class="admin-form"
          @submit.prevent="handleLogin"
        >
          <el-form-item label="账号" prop="username">
            <el-input
              v-model="form.username"
              :prefix-icon="User"
              placeholder="请输入账号"
              autocomplete="username"
            />
          </el-form-item>
          <el-form-item label="密码" prop="password">
            <el-input
              v-model="form.password"
              :prefix-icon="Lock"
              type="password"
              show-password
              placeholder="请输入密码"
              autocomplete="current-password"
              @keyup.enter="handleLogin"
            />
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="showAdminLogin = false">取消</el-button>
          <el-button type="primary" :loading="loading" @click="handleLogin">登录</el-button>
        </template>
      </el-dialog>

      <footer class="login-footer">
        <p>© 2026 校园生活服务管理后台 版权所有</p>
      </footer>
    </div>
  </div>
</template>

<script setup>
import { onMounted, onBeforeUnmount, reactive, ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Lock, User, Loading } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { useUserStore } from '@/stores/user'
import { generateWxScan, queryWxScanStatus, cancelWxScan, getWxLoginToken } from '@/api/auth'

const router = useRouter()
const route = useRoute()
const userStore = useUserStore()

// ========== 扫码登录状态 ==========
const scanLoading = ref(true)
const scanUrl = ref('')
const sessionId = ref('')
const scanStatus = ref('pending') // pending | scanned | confirmed | expired | cancelled
const scanError = ref('')
const countdown = ref(300) // 5 分钟倒计时
let pollTimer = null
let countdownTimer = null

// 生成二维码图片 URL（使用公共二维码 API）
const qrCodeUrl = computed(() => {
  if (!scanUrl.value) return ''
  // 使用在线二维码生成 API
  return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(scanUrl.value)}`
})

// ========== 管理员登录 ==========
const showAdminLogin = ref(false)
const formRef = ref()
const loading = ref(false)
const form = reactive({ username: '', password: '', remember: true })
const rules = {
  username: [{ required: true, message: '请输入账号', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}

// ========== 扫码流程 ==========
async function initScan() {
  scanLoading.value = true
  scanError.value = ''
  try {
    const data = await generateWxScan()
    scanUrl.value = data.scanUrl
    sessionId.value = data.sessionId
    scanStatus.value = 'pending'
    countdown.value = Math.floor(data.expiresIn || 300)
    startPolling()
    startCountdown()
  } catch (err) {
    // Mock 模式下生成演示二维码
    if (!import.meta.env.PROD || import.meta.env.VITE_USE_MOCK) {
      scanUrl.value = `https://open.weixin.qq.com/connect/qrconnect?appid=wx_demo&redirect_uri=&state=demo`
      sessionId.value = 'mock_' + Date.now()
      scanStatus.value = 'pending'
      countdown.value = 300
      startPolling()
      startCountdown()
    } else {
      scanError.value = err.message || '生成二维码失败'
    }
  } finally {
    scanLoading.value = false
  }
}

function startPolling() {
  stopPolling()
  pollTimer = setInterval(async () => {
    if (!sessionId.value) return
    try {
      const status = await queryWxScanStatus(sessionId.value)
      scanStatus.value = status.status

      if (status.status === 'confirmed') {
        stopPolling()
        stopCountdown()
        // 获取登录 token
        try {
          const tokenData = await getWxLoginToken(sessionId.value)
          await handleWxLoginSuccess(tokenData)
        } catch (err) {
          // Mock 模式自动登录
          if (!import.meta.env.PROD || import.meta.env.VITE_USE_MOCK) {
            await handleMockLogin()
          } else {
            ElMessage.error(err.message || '获取登录凭证失败')
            scanStatus.value = 'expired'
          }
        }
      } else if (status.status === 'expired' || status.status === 'cancelled') {
        stopPolling()
        stopCountdown()
      }
    } catch (err) {
      console.warn('轮询状态失败:', err.message)
    }
  }, 2000)
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function startCountdown() {
  stopCountdown()
  countdownTimer = setInterval(() => {
    if (countdown.value > 0) {
      countdown.value--
    } else {
      stopCountdown()
      if (scanStatus.value === 'pending') {
        scanStatus.value = 'expired'
        stopPolling()
      }
    }
  }, 1000)
}

function stopCountdown() {
  if (countdownTimer) {
    clearInterval(countdownTimer)
    countdownTimer = null
  }
}

async function handleWxLoginSuccess(tokenData) {
  stopPolling()
  stopCountdown()
  scanStatus.value = 'confirmed'

  // 保存登录信息
  userStore.setToken(tokenData.token)
  userStore.setUserInfo(tokenData.userInfo)

  ElMessage.success('微信扫码登录成功')
  await new Promise((r) => setTimeout(r, 500))
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/dashboard'
  router.replace(redirect)
}

async function handleMockLogin() {
  stopPolling()
  stopCountdown()
  scanStatus.value = 'confirmed'

  // Mock 登录
  userStore.setToken('mock_wx_token_' + Date.now())
  userStore.setUserInfo({
    nickname: '微信管理员',
    avatar: '',
    openid: 'mock_openid',
    role: 'admin',
  })

  ElMessage.success('登录成功')
  await new Promise((r) => setTimeout(r, 500))
  router.replace('/dashboard')
}

async function refreshScan() {
  stopPolling()
  stopCountdown()
  if (sessionId.value) {
    try {
      await cancelWxScan(sessionId.value)
    } catch (e) {
      // 忽略取消错误
    }
  }
  sessionId.value = ''
  scanUrl.value = ''
  scanStatus.value = 'pending'
  scanError.value = ''
  initScan()
}

// ========== 管理员账号密码登录 ==========
async function handleLogin() {
  try {
    await formRef.value.validate()
  } catch (e) {
    return
  }

  loading.value = true
  try {
    await userStore.login(form)
    if (form.remember) {
      localStorage.setItem('remembered-admin-username', form.username)
    } else {
      localStorage.removeItem('remembered-admin-username')
    }
    ElMessage.success('登录成功')
    showAdminLogin.value = false
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/dashboard'
    router.replace(redirect)
  } catch (error) {
    ElMessage.error(error.message || '登录失败，请检查账号和密码')
  } finally {
    loading.value = false
  }
}

// ========== 生命周期 ==========
onMounted(() => {
  const rememberedUsername = localStorage.getItem('remembered-admin-username')
  if (rememberedUsername) form.username = rememberedUsername
  initScan()
})

onBeforeUnmount(() => {
  stopPolling()
  stopCountdown()
  if (sessionId.value) {
    cancelWxScan(sessionId.value).catch(() => {})
  }
})
</script>

<style lang="scss" scoped>
.login-page {
  width: 100%;
  min-height: 100vh;
  display: flex;
  overflow: hidden;
}

// ==================== 左侧宣传面板 ====================
.login-hero {
  flex: 0 0 55%;
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 48px 56px 32px;
  background: linear-gradient(145deg, #e8f1fb 0%, #d0e3f7 50%, #b8d3f0 100%);
  overflow: hidden;

  &::before {
    content: '';
    position: absolute;
    top: -120px;
    right: -80px;
    width: 340px;
    height: 340px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255,255,255,0.6) 0%, rgba(255,255,255,0) 70%);
    pointer-events: none;
  }

  &::after {
    content: '';
    position: absolute;
    bottom: -80px;
    left: -60px;
    width: 280px;
    height: 280px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(43,125,232,0.08) 0%, rgba(43,125,232,0) 70%);
    pointer-events: none;
  }
}

.hero-top { position: relative; z-index: 1; }

.brand { display: flex; align-items: center; gap: 14px; }

.brand-icon {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: rgba(255,255,255,0.7);
  color: #2b7de8;
  backdrop-filter: blur(8px);
  svg { width: 28px; height: 28px; }
}

.brand-text h1 { margin: 0; font-size: 20px; font-weight: 600; color: #1a3a6b; line-height: 1.3; }

.brand-tag {
  display: inline-block;
  margin-top: 4px;
  padding: 2px 8px;
  font-size: 11px;
  color: #2b7de8;
  background: rgba(43,125,232,0.12);
  border-radius: 4px;
  letter-spacing: 0.05em;
}

.hero-center {
  position: relative;
  z-index: 1;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  max-width: 520px;
}

.hero-title { margin: 0; font-size: 42px; font-weight: 700; color: #1a2a4a; line-height: 1.25; letter-spacing: -0.02em; }
.highlight { color: #2b7de8; }

.hero-accent { width: 48px; height: 4px; margin: 20px 0 24px; background: #2b7de8; border-radius: 2px; }

.hero-subtitle { margin: 0 0 40px; font-size: 15px; color: #4a5a7a; line-height: 1.6; }

.feature-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }

.feature-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px;
  background: rgba(255,255,255,0.55);
  border-radius: 12px;
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255,255,255,0.6);
  transition: transform 0.2s ease, box-shadow 0.2s ease;

  &:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(43,125,232,0.1); }
}

.feature-icon {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  svg { width: 22px; height: 22px; }

  &--coral { background: rgba(255,138,101,0.15); color: #e8734a; }
  &--sage { background: rgba(93,163,112,0.15); color: #4a9a63; }
  &--sand { background: rgba(222,178,105,0.15); color: #c89a4a; }
  &--sky { background: rgba(100,149,237,0.15); color: #2b7de8; }
}

.feature-text h3 { margin: 0 0 4px; font-size: 14px; font-weight: 600; color: #1a2a4a; }
.feature-text p { margin: 0; font-size: 12px; color: #6a7a9a; line-height: 1.5; }

.hero-footer { position: relative; z-index: 1; text-align: center; color: #6a7a9a; font-size: 12px; line-height: 1.8; }

// ==================== 右侧登录面板 ====================
.login-main {
  flex: 0 0 45%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: 40px;
  background: #ffffff;
}

.login-card {
  width: 100%;
  max-width: 400px;
  animation: form-enter 600ms cubic-bezier(0, 0, 0.15, 1) both;
}

.login-header {
  margin-bottom: 28px;
  text-align: center;
  h2 { margin: 0 0 8px; font-size: 32px; font-weight: 700; color: #1a2a4a; letter-spacing: -0.01em; }
  p { margin: 0; font-size: 14px; color: #7a8aaa; }
}

// 扫码区域
.scan-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 260px;
  padding: 20px;
  margin-bottom: 20px;
  border-radius: 16px;
  background: #f7f9fc;
  border: 1px solid #eef1f5;
}

.scan-loading, .scan-success, .login-success, .scan-expired, .scan-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.spin-icon { color: #2b7de8; animation: spin 1s linear infinite; }

.qr-wrapper {
  position: relative;
  width: 200px;
  height: 200px;
  display: grid;
  place-items: center;
  padding: 12px;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #e4e8ef;
}

.qr-image {
  width: 176px;
  height: 176px;
  object-fit: contain;
}

.refresh-btn {
  padding: 8px 24px;
  border: 0;
  border-radius: 8px;
  background: #2b7de8;
  color: #fff;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover { background: #1a6ad4; }
}

.scan-tip { margin: 16px 0 4px; font-size: 14px; color: #4a5a7a; }
.scan-countdown { margin: 0; font-size: 12px; color: #9aabb0; }

.success-icon, .check-icon {
  width: 56px;
  height: 56px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  svg { width: 32px; height: 32px; }
}

.success-icon { background: rgba(43,125,232,0.1); color: #2b7de8; }
.check-icon { background: rgba(74,154,99,0.1); color: #4a9a63; }

.success-text { margin: 0; font-size: 18px; font-weight: 600; color: #1a2a4a; }
.success-hint { margin: 0; font-size: 13px; color: #7a8aaa; }

.expired-icon {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  color: #9aabb0;
  svg { width: 32px; height: 32px; }
}

.expired-text, .error-text { margin: 0; font-size: 15px; color: #6a7a9a; }

// 其他登录
.alternate-login { margin-top: 8px; }

.alternate-title {
  display: flex;
  align-items: center;
  gap: 14px;
  color: #9aabb0;
  font-size: 12px;
  margin-bottom: 14px;

  &::before, &::after {
    content: '';
    height: 1px;
    flex: 1;
    background: #e4e8ef;
  }
}

.admin-login {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px 20px;
  border: 1px solid #e4e8ef;
  border-radius: 8px;
  background: #ffffff;
  color: #4a5a7a;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover { border-color: #2b7de8; color: #2b7de8; background: rgba(43,125,232,0.04); }
  .el-icon { font-size: 16px; }
}

.login-footer { margin-top: 32px; text-align: center; color: #9aabb0; font-size: 12px; }

// 管理员表单
.admin-form {
  :deep(.el-form-item) { margin-bottom: 20px; }
  :deep(.el-form-item__label) { height: auto; padding-bottom: 6px; line-height: 1.4; font-size: 13px; font-weight: 500; color: #4a5a7a; }
  :deep(.el-input__wrapper) { min-height: 48px; padding-inline: 14px; border-radius: 8px; background: #f7f9fc; box-shadow: 0 0 0 1px #e4e8ef inset; }
  :deep(.el-input__wrapper:hover) { box-shadow: 0 0 0 1px #c5cfdd inset; }
  :deep(.el-input__wrapper.is-focus) { background: #ffffff; box-shadow: 0 0 0 1px #2b7de8 inset, 0 0 0 3px rgba(43,125,232,0.1); }
}

// 动画
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

@keyframes form-enter {
  from { opacity: 0; transform: translateY(16px); }
  to { opacity: 1; transform: translateY(0); }
}

// 响应式
@media (max-width: 960px) {
  .login-page { flex-direction: column; }
  .login-hero { flex: none; padding: 32px 32px 24px; }
  .hero-center { padding: 24px 0; }
  .hero-title { font-size: 32px; }
  .feature-grid { grid-template-columns: 1fr 1fr; gap: 12px; }
  .login-main { padding: 32px 24px; }
}

@media (max-width: 560px) {
  .login-hero { padding: 24px 20px 16px; }
  .hero-title { font-size: 26px; }
  .feature-grid { grid-template-columns: 1fr; }
  .login-main { padding: 24px 20px; }
  .login-header h2 { font-size: 26px; }
}
</style>
