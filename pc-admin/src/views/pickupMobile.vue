<template>
  <main class="preview-shell">
    <section class="phone-preview" aria-label="取件码查询移动端预览">
      <div class="phone-statusbar">
        <span>11:48</span>
        <span class="status-icons" aria-hidden="true">▮▮▮ ◉ ▰</span>
      </div>

      <div v-if="view === 'query'" class="mobile-screen query-screen">
        <section class="hero">
          <img class="hero-background" :src="heroBg" alt="" />
          <div class="hero-copy">
            <h1>取件码查询</h1>
            <p>输入手机号尾号后4位</p>
            <p>快速查询取件码</p>
          </div>
          <div class="security-callout">
            <img :src="securedFilled" alt="" />
            <span>数据仅用于取件码查询，保护个人信息安全</span>
          </div>
        </section>

        <div class="query-content">
          <section class="query-panel">
            <h2>请输入手机号尾号后4位</h2>
            <div class="input-wrap" :class="{ focused: inputFocused }">
              <img :src="mobileIcon" alt="" />
              <input
                v-model="phoneSuffix"
                inputmode="numeric"
                maxlength="4"
                placeholder="请输入尾号后4位"
                aria-label="手机号尾号后4位"
                @input="sanitizeSuffix"
                @focus="inputFocused = true"
                @blur="inputFocused = false"
                @keyup.enter="query"
              />
              <span>{{ phoneSuffix.length }}/4</span>
            </div>
            <button class="query-button" :disabled="loading" @click="query">
              <img v-if="!loading" :src="searchIcon" alt="" />
              <span>{{ loading ? '查询中' : '查询取件码' }}</span>
            </button>
            <p v-if="errorMessage" class="error-message">{{ errorMessage }}</p>
          </section>

          <section class="tips-panel">
            <h2><img :src="lightbulbIcon" alt="" />查询小贴士</h2>
            <p>1. 请输入手机号尾号后4位进行查询</p>
            <p>2. 可能存在多个相同尾号结果</p>
            <p>3. 查询结果仅在本设备显示，关闭或清空后将无法恢复</p>
          </section>

          <button class="help-card" @click="showHelp = true">
            <img :src="heroBg" alt="" />
            <span>
              <strong>忘记手机号？</strong>
              <small>联系客服或快递员协助查询</small>
            </span>
            <b aria-hidden="true">›</b>
          </button>
        </div>
      </div>

      <div v-else-if="view === 'result'" class="mobile-screen result-screen">
        <header class="result-topbar">
          <button class="back-button" aria-label="返回查询" @click="backToQuery">‹</button>
          <h1>查询结果</h1>
          <span class="topbar-menu" aria-hidden="true">••• <i></i> ◎</span>
        </header>

        <section class="success-panel">
          <span class="success-icon">✓</span>
          <span>
            <strong>查询成功</strong>
            <small>共找到 {{ results.length }} 条取件码信息</small>
          </span>
        </section>

        <div class="result-list">
          <article v-for="(item, index) in results" :key="item.id" class="result-card">
            <span class="result-index">{{ index + 1 }}</span>
            <div class="result-content">
              <h2>{{ item.expressCompany }}</h2>
              <dl>
                <div>
                  <dt>取件码</dt>
                  <dd class="code-row"><strong>{{ item.pickupCode }}</strong><button @click="copyCode(item.pickupCode)"><img :src="copyIcon" alt="" />复制</button></dd>
                </div>
                <div>
                  <dt>柜机位置</dt>
                  <dd>{{ item.lockerLocation }}</dd>
                </div>
                <div>
                  <dt>存入时间</dt>
                  <dd>{{ item.storedAt }}</dd>
                </div>
              </dl>
            </div>
          </article>
        </div>

        <section class="warm-note">
          <img :src="securedFilled" alt="" />
          <span><strong>温馨提示</strong><small>请尽快前往取件，避免超时产生额外费用</small><small>如有疑问，请联系快递员或客服</small></span>
        </section>

        <div class="action-row">
          <button @click="backToQuery">重新查询</button>
          <button @click="openHistory">查看记录</button>
        </div>
      </div>

      <div v-else class="mobile-screen history-screen">
        <header class="history-topbar">
          <button class="back-button" aria-label="返回查询" @click="backToQuery">‹</button>
          <h1>查询记录</h1>
          <span></span>
        </header>

        <section class="history-privacy">
          <img :src="securedFilled" alt="" />
          <span>
            <strong>记录仅保存在本机</strong>
            <small>仅保存手机尾号、查询时间和结果数量，不保存姓名及取件码</small>
          </span>
        </section>

        <div class="history-heading">
          <h2>本机查询记录 <small>共 {{ historyRecords.length }} 条</small></h2>
          <button :disabled="!historyRecords.length" @click="requestClearHistory"><img :src="deleteIcon" alt="" />全部清空</button>
        </div>

        <div v-if="historyRecords.length" class="history-list">
          <article v-for="record in historyRecords" :key="record.id" class="history-card">
            <span class="history-icon"><img :src="dataSearchIcon" alt="" /></span>
            <div>
              <strong>手机尾号 {{ record.phoneSuffix }}</strong>
              <small>{{ record.queryTime }}</small>
              <em>找到 {{ record.resultCount }} 条取件信息</em>
            </div>
            <span class="history-actions">
              <button @click="requery(record.phoneSuffix)">再次查询</button>
              <button aria-label="删除这条记录" @click="requestDeleteHistory(record.id)"><img :src="deleteIcon" alt="" /></button>
            </span>
          </article>
        </div>

        <section v-else class="history-empty">
          <img :src="searchErrorIcon" alt="" />
          <h2>暂无查询记录</h2>
          <p>完成取件码查询后，这里会保存不含敏感信息的本机记录</p>
          <button @click="backToQuery">去查询</button>
        </section>

        <p class="retention-note"><img :src="lockIcon" alt="" />查询记录最多保留 7 天，超过后自动清理</p>
      </div>

      <nav class="tabbar">
        <button :class="{ active: view !== 'history' }" @click="backToQuery"><img :src="dataSearchIcon" alt="" /><span>查询</span></button>
        <button :class="{ active: view === 'history' }" @click="openHistory"><img :src="lightbulbIcon" alt="" /><span>记录</span></button>
        <button @click="mineMessage"><img :src="securedIcon" alt="" /><span>我的</span></button>
      </nav>

      <div v-if="showHelp" class="modal-backdrop" @click.self="showHelp = false">
        <section class="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
          <h2 id="help-title">忘记手机号</h2>
          <p>请联系快递员或服务台，提供姓名和快递公司协助查询。</p>
          <button @click="showHelp = false">知道了</button>
        </section>
      </div>
      <div v-if="confirmMode" class="modal-backdrop" @click.self="confirmMode = ''">
        <section class="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <h2 id="confirm-title">{{ confirmMode === 'clear' ? '清空记录' : '删除记录' }}</h2>
          <p>{{ confirmMode === 'clear' ? '将清空本机上的全部查询记录，此操作不可恢复。' : '仅删除本机上的这条查询记录，确定继续吗？' }}</p>
          <div>
            <button @click="confirmMode = ''">取消</button>
            <button @click="confirmHistoryAction">{{ confirmMode === 'clear' ? '全部清空' : '删除' }}</button>
          </div>
        </section>
      </div>
      <p v-if="toastMessage" class="toast" role="status">{{ toastMessage }}</p>
    </section>
  </main>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue'
import heroBg from '../../校园小程序前端/assets/pickup-hero-bg.png'
import securedFilled from '../../校园小程序前端/assets/pickup-icons/secured-filled.png'
import securedIcon from '../../校园小程序前端/assets/pickup-icons/secured.png'
import mobileIcon from '../../校园小程序前端/assets/pickup-icons/mobile.png'
import searchIcon from '../../校园小程序前端/assets/pickup-icons/search.png'
import dataSearchIcon from '../../校园小程序前端/assets/pickup-icons/data-search.png'
import lightbulbIcon from '../../校园小程序前端/assets/pickup-icons/lightbulb-circle.png'
import copyIcon from '../../校园小程序前端/assets/pickup-icons/copy.png'
import deleteIcon from '../../校园小程序前端/assets/pickup-icons/delete.png'
import searchErrorIcon from '../../校园小程序前端/assets/pickup-icons/search-error.png'
import lockIcon from '../../校园小程序前端/assets/pickup-icons/lock-on-filled.png'

const HISTORY_STORAGE_KEY = 'pickupQueryHistory'
const HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000

const view = ref('query')
const phoneSuffix = ref('')
const inputFocused = ref(false)
const loading = ref(false)
const errorMessage = ref('')
const showHelp = ref(false)
const toastMessage = ref('')
const historyRecords = ref(readHistory())
const confirmMode = ref('')
const pendingDeleteId = ref('')
let toastTimer = null

const sampleResults = [
  { id: 1, expressCompany: '韵达快递', pickupCode: '5287', lockerLocation: 'A-12号柜', storedAt: '2024-05-26 15:30:22' },
  { id: 2, expressCompany: '中通快递', pickupCode: '9153', lockerLocation: 'B-07号柜', storedAt: '2024-05-26 14:18:05' },
]
const results = ref([])

function sanitizeSuffix() {
  phoneSuffix.value = phoneSuffix.value.replace(/\D/g, '').slice(0, 4)
}

function query() {
  phoneSuffix.value = phoneSuffix.value.replace(/\D/g, '').slice(0, 4)
  errorMessage.value = ''
  if (phoneSuffix.value.length !== 4) {
    errorMessage.value = '请输入4位手机尾号'
    return
  }
  loading.value = true
  window.setTimeout(() => {
    loading.value = false
    if (phoneSuffix.value === '0000') {
      results.value = []
      errorMessage.value = '未找到相关取件信息，请核对手机尾号'
      return
    }
    results.value = sampleResults.map((item) => ({ ...item }))
    addHistory({
      id: `${Date.now()}_${phoneSuffix.value}`,
      phoneSuffix: phoneSuffix.value,
      queryTime: formatTime(Date.now()),
      resultCount: results.value.length,
      timestamp: Date.now(),
    })
    sessionStorage.setItem('pickupQueryResult', JSON.stringify({
      phoneSuffix: phoneSuffix.value,
      results: results.value,
      expiresAt: Date.now() + 3 * 60 * 1000,
    }))
    view.value = 'result'
  }, 420)
}

function backToQuery() {
  view.value = 'query'
  errorMessage.value = ''
  results.value = []
  sessionStorage.removeItem('pickupQueryResult')
}

async function copyCode(code) {
  try {
    await navigator.clipboard.writeText(code)
    showToast('取件码已复制')
  } catch {
    showToast(`取件码：${code}`)
  }
}

function openHistory() {
  historyRecords.value = readHistory()
  view.value = 'history'
}

function mineMessage() {
  showToast('个人中心即将开放')
}

function showToast(message) {
  window.clearTimeout(toastTimer)
  toastMessage.value = message
  toastTimer = window.setTimeout(() => { toastMessage.value = '' }, 1800)
}

function formatTime(timestamp) {
  const date = new Date(timestamp)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function readHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]')
    const records = (Array.isArray(stored) ? stored : [])
      .filter((item) => item && /^\d{4}$/.test(String(item.phoneSuffix)) && Date.now() - Number(item.timestamp) <= HISTORY_RETENTION_MS)
      .sort((a, b) => Number(b.timestamp) - Number(a.timestamp))
      .slice(0, 20)
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(records))
    return records
  } catch {
    localStorage.removeItem(HISTORY_STORAGE_KEY)
    return []
  }
}

function addHistory(record) {
  const records = readHistory().filter((item) => item.phoneSuffix !== record.phoneSuffix)
  records.unshift(record)
  historyRecords.value = records.slice(0, 20)
  localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(historyRecords.value))
}

function requery(suffix) {
  phoneSuffix.value = suffix
  results.value = []
  errorMessage.value = ''
  view.value = 'query'
}

function requestDeleteHistory(id) {
  pendingDeleteId.value = id
  confirmMode.value = 'delete'
}

function requestClearHistory() {
  if (!historyRecords.value.length) return
  confirmMode.value = 'clear'
}

function confirmHistoryAction() {
  if (confirmMode.value === 'clear') {
    historyRecords.value = []
    localStorage.removeItem(HISTORY_STORAGE_KEY)
    showToast('记录已清空')
  } else {
    historyRecords.value = historyRecords.value.filter((item) => item.id !== pendingDeleteId.value)
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(historyRecords.value))
    showToast('记录已删除')
  }
  confirmMode.value = ''
  pendingDeleteId.value = ''
}

onBeforeUnmount(() => {
  window.clearTimeout(toastTimer)
  sessionStorage.removeItem('pickupQueryResult')
})
</script>

<style scoped>
.preview-shell {
  min-height: 100vh;
  padding: 36px 24px;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  background: #edf2f9;
  color: #14213d;
}

.phone-preview {
  position: relative;
  width: min(100%, 390px);
  height: min(844px, calc(100vh - 48px));
  min-height: 620px;
  overflow: hidden;
  border: 1px solid #dce4ef;
  border-radius: 30px;
  background: #f8fafe;
  box-shadow: 0 24px 64px rgba(23, 52, 94, .18);
}

.phone-statusbar {
  position: absolute;
  z-index: 4;
  inset: 0 0 auto;
  height: 38px;
  padding: 10px 18px 0;
  box-sizing: border-box;
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
  color: #0f1e34;
  pointer-events: none;
}

.status-icons { letter-spacing: 2px; font-size: 10px; }
.mobile-screen { height: 100%; overflow-y: auto; box-sizing: border-box; padding-bottom: 86px; scrollbar-width: none; }
.mobile-screen::-webkit-scrollbar { display: none; }
.query-screen { background: #f8fafe; }
.hero { position: relative; height: 310px; overflow: hidden; border-radius: 0 0 20px 20px; background: #1769ff; }
.hero-background { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }
.hero-copy { position: absolute; top: 92px; left: 28px; color: #fff; }
.hero-copy h1 { margin: 0 0 16px; font-size: 30px; line-height: 1.2; }
.hero-copy p { margin: 6px 0; font-size: 16px; line-height: 1.35; }
.security-callout { position: absolute; right: 22px; bottom: 18px; left: 22px; min-height: 56px; box-sizing: border-box; padding: 12px 14px; display: flex; align-items: center; justify-content: center; gap: 8px; border: 1px solid rgba(255,255,255,.8); border-radius: 12px; background: rgba(255,255,255,.95); box-shadow: 0 12px 24px rgba(20, 54, 104, .2); color: #1769ff; font-size: 12px; font-weight: 600; text-align: center; }
.security-callout img { width: 17px; height: 17px; }
.query-content { padding: 18px 16px 26px; }
.query-panel { padding: 24px; border-radius: 16px; background: #fff; box-shadow: 0 8px 24px rgba(30,55,91,.08); }
.query-panel h2 { margin: 0 0 16px; font-size: 18px; line-height: 1.3; }
.input-wrap { height: 48px; display: flex; align-items: center; padding: 0 12px; box-sizing: border-box; border: 1px solid #dce3ef; border-radius: 9px; background: #fff; }
.input-wrap.focused { border-color: #1769ff; box-shadow: 0 0 0 3px rgba(23,105,255,.1); }
.input-wrap img { width: 17px; height: 17px; margin-right: 10px; }
.input-wrap input { min-width: 0; flex: 1; border: 0; outline: 0; font: inherit; font-size: 15px; color: #14213d; }
.input-wrap input::placeholder { color: #a7b2c5; }
.input-wrap span { color: #8f9db5; font-size: 13px; }
.query-button { width: 100%; height: 48px; margin-top: 20px; display: flex; align-items: center; justify-content: center; gap: 8px; border: 0; border-radius: 9px; background: #1769ff; color: #fff; font: inherit; font-size: 16px; font-weight: 600; cursor: pointer; }
.query-button:disabled { opacity: .72; cursor: wait; }
.query-button img { width: 18px; height: 18px; }
.error-message { margin: 10px 0 0; color: #d84a4a; font-size: 12px; }
.tips-panel { margin-top: 18px; padding: 18px 20px; border: 1px solid #edf2fb; border-radius: 16px; background: #f4f7fd; }
.tips-panel h2 { margin: 0 0 10px; display: flex; align-items: center; gap: 8px; font-size: 16px; color: #1769ff; }
.tips-panel h2 img { width: 17px; height: 17px; }
.tips-panel p { margin: 7px 0; font-size: 12px; line-height: 1.4; color: #63708a; }
.help-card { width: 100%; min-height: 68px; margin-top: 16px; display: flex; align-items: center; padding: 10px 12px; box-sizing: border-box; border: 1px solid #edf2fb; border-radius: 14px; background: #f4f7fd; text-align: left; cursor: pointer; }
.help-card img { width: 64px; height: 48px; object-fit: cover; object-position: 78% 53%; border-radius: 9px; }
.help-card span { flex: 1; min-width: 0; padding-left: 12px; }
.help-card strong, .help-card small { display: block; }
.help-card strong { font-size: 15px; }
.help-card small { margin-top: 3px; font-size: 11px; color: #71809a; }
.help-card b { padding: 0 5px; font-size: 30px; font-weight: 300; color: #6b83af; }
.result-screen { padding: 50px 16px 104px; background: #f8fafe; }
.result-topbar { height: 38px; display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
.result-topbar h1 { margin: 0; font-size: 19px; }
.back-button { width: 32px; padding: 0; border: 0; background: transparent; font-size: 37px; font-weight: 300; line-height: 1; cursor: pointer; }
.topbar-menu { width: 64px; height: 30px; display: flex; align-items: center; justify-content: center; gap: 5px; border: 1px solid #e3e8f0; border-radius: 18px; background: #fff; font-size: 12px; letter-spacing: 1px; }
.topbar-menu i { width: 1px; height: 16px; background: #e5e9ef; }
.success-panel { min-height: 90px; padding: 18px 24px; box-sizing: border-box; display: flex; align-items: center; border: 1px solid #d5f1e4; border-radius: 16px; background: #f0fbf6; }
.success-icon { width: 38px; height: 38px; display: grid; place-items: center; flex: 0 0 auto; border-radius: 50%; background: #28bb7b; color: #fff; font-size: 26px; font-weight: 700; }
.success-panel > span:last-child { padding-left: 14px; }
.success-panel strong, .success-panel small { display: block; }
.success-panel strong { color: #1c9566; font-size: 18px; }
.success-panel small { margin-top: 3px; font-size: 12px; }
.result-list { margin-top: 18px; }
.result-card { display: flex; padding: 18px; border-radius: 16px; background: #fff; box-shadow: 0 8px 24px rgba(30,56,92,.08); }
.result-card + .result-card { margin-top: 14px; }
.result-index { width: 24px; height: 24px; display: grid; place-items: center; flex: 0 0 auto; border-radius: 50%; background: #3287f5; color: #fff; font-size: 12px; font-weight: 600; }
.result-content { min-width: 0; flex: 1; padding-left: 12px; }
.result-content h2 { margin: 0; font-size: 16px; }
.result-content dl { margin: 14px 0 0; }
.result-content dl > div + div { margin-top: 11px; }
.result-content dt { color: #8190a8; font-size: 11px; }
.result-content dd { margin: 2px 0 0; color: #20304b; font-size: 13px; }
.code-row { display: flex; align-items: center; justify-content: space-between; }
.code-row strong { font-family: 'DIN Alternate','Courier New',monospace; font-size: 24px; }
.code-row button { display: inline-flex; align-items: center; gap: 4px; border: 0; border-radius: 6px; padding: 5px 7px; background: #edf4ff; color: #1769ff; font: inherit; font-size: 11px; cursor: pointer; }
.code-row img { width: 13px; height: 13px; }
.warm-note { display: flex; margin-top: 18px; padding: 16px 18px; border-radius: 14px; background: #f1f5fd; }
.warm-note img { width: 17px; height: 17px; flex: 0 0 auto; margin-top: 2px; }
.warm-note span { padding-left: 9px; }
.warm-note strong, .warm-note small { display: block; }
.warm-note strong { font-size: 15px; color: #1769ff; }
.warm-note small { margin-top: 5px; color: #71809a; font-size: 11px; line-height: 1.35; }
.action-row { display: flex; gap: 10px; margin-top: 18px; }
.action-row button { flex: 1; height: 44px; border: 1px solid #b9d1fa; border-radius: 9px; background: #fff; color: #1769ff; font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; }
.action-row button:last-child { border-color: #1769ff; background: #1769ff; color: #fff; }
.history-screen { padding: 50px 16px 104px; background: #f8fafe; }
.history-topbar { height: 38px; display: grid; grid-template-columns: 34px 1fr 34px; align-items: center; margin-bottom: 18px; }
.history-topbar h1 { margin: 0; font-size: 19px; text-align: center; }
.history-privacy { display: flex; align-items: flex-start; padding: 16px; border: 1px solid #dfe8f8; border-radius: 14px; background: #f1f5fd; }
.history-privacy > img { width: 18px; height: 18px; flex: 0 0 auto; margin-top: 1px; }
.history-privacy > span { min-width: 0; padding-left: 9px; }
.history-privacy strong, .history-privacy small { display: block; }
.history-privacy strong { font-size: 14px; color: #1769ff; }
.history-privacy small { margin-top: 5px; font-size: 11px; line-height: 1.45; color: #71809a; }
.history-heading { min-height: 58px; display: flex; align-items: center; justify-content: space-between; }
.history-heading h2 { margin: 0; font-size: 15px; }
.history-heading h2 small { margin-left: 5px; color: #8190a8; font-size: 11px; font-weight: 400; }
.history-heading > button { display: flex; align-items: center; gap: 4px; border: 0; background: transparent; color: #f04444; font: inherit; font-size: 11px; cursor: pointer; }
.history-heading > button:disabled { opacity: .35; cursor: default; }
.history-heading > button img { width: 13px; height: 13px; }
.history-list { display: flex; flex-direction: column; gap: 12px; }
.history-card { min-height: 92px; display: flex; align-items: center; padding: 14px; box-sizing: border-box; border-radius: 14px; background: #fff; box-shadow: 0 8px 24px rgba(30,56,92,.07); }
.history-icon { width: 40px; height: 40px; display: grid; place-items: center; flex: 0 0 auto; border-radius: 50%; background: #edf4ff; }
.history-icon img { width: 21px; height: 21px; }
.history-card > div { min-width: 0; flex: 1; padding: 0 9px; }
.history-card > div strong, .history-card > div small, .history-card > div em { display: block; }
.history-card > div strong { font-size: 13px; color: #20304b; }
.history-card > div small { margin-top: 3px; color: #8190a8; font-size: 10px; }
.history-card > div em { margin-top: 3px; color: #1769ff; font-size: 10px; font-style: normal; }
.history-actions { display: flex; align-items: center; flex: 0 0 auto; }
.history-actions button { height: 30px; margin: 0; padding: 0 8px; border: 1px solid #b9d1fa; border-radius: 7px; background: #fff; color: #1769ff; font: inherit; font-size: 10px; cursor: pointer; }
.history-actions button:last-child { width: 30px; display: grid; place-items: center; margin-left: 5px; padding: 0; border: 0; background: #fff4f4; }
.history-actions button img { width: 14px; height: 14px; }
.history-empty { min-height: 390px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 22px; box-sizing: border-box; border-radius: 14px; background: #fff; text-align: center; }
.history-empty > img { width: 84px; height: 84px; }
.history-empty h2 { margin: 14px 0 0; font-size: 17px; }
.history-empty p { max-width: 250px; margin: 7px 0 0; color: #8190a8; font-size: 11px; line-height: 1.55; }
.history-empty button { height: 38px; margin-top: 20px; padding: 0 28px; border: 0; border-radius: 8px; background: #1769ff; color: #fff; font: inherit; font-size: 13px; cursor: pointer; }
.retention-note { display: flex; align-items: center; justify-content: center; gap: 5px; margin: 20px 0 0; color: #8f9db5; font-size: 10px; }
.retention-note img { width: 12px; height: 12px; }
.tabbar { position: absolute; right: 0; bottom: 0; left: 0; height: 70px; display: flex; border-top: 1px solid #edf1f7; background: rgba(255,255,255,.98); }
.tabbar button { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; border: 0; background: transparent; color: #1d2b43; font: inherit; font-size: 11px; cursor: pointer; }
.tabbar button.active { color: #1769ff; font-weight: 600; }
.tabbar button img { width: 24px; height: 24px; }
.modal-backdrop { position: absolute; inset: 0; z-index: 20; display: grid; place-items: center; padding: 24px; background: rgba(13,26,48,.38); }
.help-modal { width: 100%; box-sizing: border-box; padding: 22px; border-radius: 16px; background: #fff; box-shadow: 0 20px 48px rgba(11,29,58,.2); }
.help-modal h2 { margin: 0; font-size: 18px; }
.help-modal p { margin: 12px 0 20px; color: #63708a; font-size: 13px; line-height: 1.5; }
.help-modal button { width: 100%; height: 42px; border: 0; border-radius: 8px; background: #1769ff; color: #fff; font: inherit; cursor: pointer; }
.confirm-modal { width: 100%; box-sizing: border-box; padding: 22px; border-radius: 16px; background: #fff; box-shadow: 0 20px 48px rgba(11,29,58,.2); }
.confirm-modal h2 { margin: 0; font-size: 18px; }
.confirm-modal p { margin: 12px 0 20px; color: #63708a; font-size: 13px; line-height: 1.5; }
.confirm-modal > div { display: flex; gap: 10px; }
.confirm-modal button { flex: 1; height: 42px; border: 1px solid #dce3ef; border-radius: 8px; background: #fff; color: #20304b; font: inherit; cursor: pointer; }
.confirm-modal button:last-child { border-color: #f04444; background: #f04444; color: #fff; }
.toast { position: absolute; z-index: 30; right: 50%; bottom: 92px; max-width: calc(100% - 48px); margin: 0; padding: 9px 14px; box-sizing: border-box; transform: translateX(50%); border-radius: 8px; background: rgba(15,30,52,.9); color: #fff; font-size: 12px; line-height: 1.4; text-align: center; white-space: nowrap; }
@media (max-width: 480px) {
  .preview-shell { padding: 0; place-items: stretch; }
  .phone-preview { width: 100%; height: 100vh; min-height: 100vh; border: 0; border-radius: 0; box-shadow: none; }
}
</style>
