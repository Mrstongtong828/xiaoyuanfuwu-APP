// 菜鸟驿站工作台 → 取件码数据自动同步脚本
// 流程：登录菜鸟工作台（持久化会话）→ 打开查件页 → 按日期导出 Excel → 解析
// 用法：
//   node sync.mjs login       仅登录/建立会话（首次需扫码或完成滑块验证）
//   node sync.mjs explore     登录后打开查件页并导出页面快照（用于调试选择器）
//   node sync.mjs run         导出 + 解析（默认最近 7 天）
//   node sync.mjs export-only 只导出 Excel，不导入
// 配置：config.json。账号登录会话只保存在独立的本机 Chrome 资料目录中。
import { chromium } from 'playwright-core'
import XLSX from 'xlsx'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { parsePickupImportMatrix } from './pickupImport.js'
import { queryCainiaoParcels, validatePhoneSuffix } from './parcel-query.mjs'
import { createEnrichedMatrix, enrichParcelBatch, mergePreviousContacts } from './parcel-enrichment.mjs'
import {
  ACCOUNT_ID_PATTERN,
  accountProfileDir,
  createAccount,
  getAccount,
  loadSettings,
  publicSettings,
  saveSettings,
} from './agent-config.mjs'
import { createSignedHeaders } from './request-signing.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const AGENT_VERSION = '3.2.0'
const PROTOCOL_VERSION = 5

// ---------- 配置 ----------
const configPath = path.join(__dirname, 'config.json')
const defaultConfig = {
  loginUrl: 'https://cainiaoyz.i56.taobao.com',
  billSearchUrl: 'https://cainiaoyizhan.cainiao.com/poststation/billSearch.htm',
  days: 7, // 默认导出最近 N 天（结束日期 = 昨天）
  startDate: '', // 可选，覆盖 days
  endDate: '', // 可选，覆盖 days
  loginWaitSeconds: 300, // 等待手动登录的最长时间
  serverPort: 8787, // 本地同步服务端口（后台“同步包裹信息”调用）
  enrichmentEnabled: true,
  enrichmentBatchSize: 100,
  enrichmentDelayMs: 1500,
  allowedOrigins: [
    'https://cloudbase-d8gtw42z6fee2ec90-1457758018.tcloudbaseapp.com',
    'http://127.0.0.1:4173',
    'http://localhost:4173',
    'http://127.0.0.1:5173',
    'http://localhost:5173',
  ],
}
let config = { ...defaultConfig }
if (fs.existsSync(configPath)) {
  config = { ...defaultConfig, ...JSON.parse(fs.readFileSync(configPath, 'utf8')) }
}
const downloadDir = path.join(__dirname, 'downloads')
fs.mkdirSync(downloadDir, { recursive: true })
fs.mkdirSync(path.join(__dirname, 'profiles'), { recursive: true })
let settings = loadSettings(__dirname)

// ---------- 日期 ----------
function pad(n) { return String(n).padStart(2, '0') }
function fmt(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
function resolveDates(overrides = {}) {
  const explicitStart = overrides.startDate || config.startDate
  const explicitEnd = overrides.endDate || config.endDate
  if (explicitStart && explicitEnd) return { startDate: explicitStart, endDate: explicitEnd }
  const days = Math.max(1, Math.min(31, Number(overrides.days) || Number(config.days) || 7))
  const end = new Date()
  end.setDate(end.getDate() - 1) // 默认到昨天
  const start = new Date(end)
  start.setDate(start.getDate() - (days - 1))
  return { startDate: fmt(start), endDate: fmt(end) }
}

// ---------- 浏览器 ----------
async function launch(accountId, options = {}) {
  const profileDir = accountProfileDir(__dirname, accountId)
  fs.mkdirSync(profileDir, { recursive: true })
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: options.headless === true,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    args: ['--disable-blink-features=AutomationControlled'],
  })
  const page = context.pages()[0] || (await context.newPage())
  return { context, page }
}

function isLoginPage(url) {
  return /cnlogin.cainiao.com|login/.test(url)
}

class NeedsLoginError extends Error {
  constructor(message = '菜鸟登录会话已失效，需要重新登录') {
    super(message)
    this.code = 'NEEDS_LOGIN'
  }
}

// 计划任务只检测会话；首次登录和风控验证必须通过显式登录操作由人工完成。
async function ensureLogin(page, job, options = {}) {
  const interactive = options.interactive === true
  const report = (msg) => { if (job) { job.stage = '登录'; job.message = msg } console.log(msg) }
  report('→ 检查菜鸟工作台登录状态 ...')
  await page.goto(config.loginUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(2500)

  if (!isLoginPage(page.url())) {
    console.log('✓ 已登录（复用会话）')
    if (job) job.message = '已登录（复用会话）'
    return
  }

  if (isLoginPage(page.url())) {
    if (!interactive) throw new NeedsLoginError()
    console.log('⚠ 需要登录菜鸟工作台。')
    console.log('  请在自动弹出的浏览器窗口中完成登录（账号密码 / 短信 / 滑块均可），登录完成后将自动继续导出。')
    if (job) job.message = '请在弹出的浏览器窗口中登录菜鸟工作台（cainiaoyz.i56.taobao.com），登录后自动继续'
    const deadline = Date.now() + config.loginWaitSeconds * 1000
    while (Date.now() < deadline) {
      await page.waitForTimeout(2000)
      if (!isLoginPage(page.url())) break
    }
    if (isLoginPage(page.url())) {
      throw new Error('等待登录超时，请重新运行')
    }
  }
  console.log('✓ 登录成功')
  if (job) job.message = '登录成功'
}

// 打开查件页
async function openBillSearch(page) {
  console.log('→ 打开查件订单数据页 ...')
  await page.goto(config.billSearchUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(3500)
}

// 探索模式：保存页面 HTML 与截图，便于核对选择器
async function explore(page) {
  await openBillSearch(page)
  const html = await page.content()
  fs.writeFileSync(path.join(__dirname, 'billSearch-dump.html'), html, 'utf8')
  await page.screenshot({ path: path.join(__dirname, 'billSearch-dump.png'), fullPage: false })
  console.log('✓ 已保存 billSearch-dump.html / billSearch-dump.png')
  console.log('当前 URL:', page.url())
}

// 设置日期并导出
async function setDateRange(page, startDate, endDate) {
  const setInput = async (selector, value) => {
    const input = page.locator(selector).first()
    if (!(await input.count())) return false
    await input.click()
    await input.press('Control+A')
    await input.fill(value)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    return true
  }
  await setInput('#J_DateFrom', startDate)
  await setInput('#J_DateTo', endDate)
  await page.waitForTimeout(800)
}

async function exportExcel(page, job, overrides = {}) {
  const { startDate, endDate } = resolveDates(overrides)
  console.log(`→ 设置导出日期：${startDate} ~ ${endDate}`)
  if (job) job.message = `设置导出日期：${startDate} ~ ${endDate}`

  await setDateRange(page, startDate, endDate)

  // 查询
  const queryBtn = page.locator('.btn-search').first()
  if (await queryBtn.count()) {
    await queryBtn.click()
    await page.waitForTimeout(3000)
  } else {
    throw new Error('未找到“查询”按钮')
  }

  // 导出
  const exportBtn = page.locator('.J_DataOut').first()
  if (!(await exportBtn.count())) {
    fs.writeFileSync(path.join(__dirname, 'billSearch-dump.html'), await page.content(), 'utf8')
    throw new Error('未找到“导出表单”按钮，已保存页面快照 billSearch-dump.html')
  }
  console.log('→ 点击导出表单 ...')
  if (job) job.message = '点击导出表单，等待下载'
  const downloadPromise = page.waitForEvent('download', { timeout: 60000 }).catch(() => null)
  await exportBtn.click()
  let download = await downloadPromise

  // 兼容：导出可能是新页面/iframe 触发的下载
  if (!download) {
    await page.waitForTimeout(8000)
    download = await downloadPromise
  }
  if (!download) {
    // 若打开了新标签页，尝试接管
    const pages = page.context().pages()
    for (const p of pages) {
      if (p !== page && p.url().includes('export')) {
        const resp = await p.waitForLoadState('domcontentloaded').catch(() => null)
        void resp
      }
    }
    await page.waitForTimeout(3000)
    download = await downloadPromise
  }
  if (!download) {
    fs.writeFileSync(path.join(__dirname, 'billSearch-dump.html'), await page.content(), 'utf8')
    throw new Error('导出未产生下载文件，已保存页面快照 billSearch-dump.html')
  }

  const match = download.suggestedFilename().match(/\.(xls|xlsx)$/i)
  const ext = match ? match[0] : '.xls'
  const accountToken = overrides.accountId && ACCOUNT_ID_PATTERN.test(overrides.accountId) ? `-${overrides.accountId}` : ''
  const filePath = path.join(downloadDir, `cainiao-export${accountToken}-${startDate}-${endDate}${ext}`)
  await download.saveAs(filePath)
  console.log('✓ 已导出:', filePath)
  if (job) job.message = `已导出 ${path.basename(filePath)}`
  return filePath
}

// 只在本机解析；云端导入由已登录的后台页面完成。
async function parseExport(filePath, job) {
  const wb = XLSX.readFile(filePath)
  const ws = wb.Sheets[wb.SheetNames[0]]
  const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false })
  const records = parsePickupImportMatrix(matrix)
  if (!records.length) throw new Error('Excel 中没有解析出有效记录')
  console.log(`→ 解析出 ${records.length} 条有效记录`)
  if (job) job.message = `已解析 ${records.length} 条记录，等待后台导入`
  return {
    records,
    total: records.length,
    sourceFile: path.basename(filePath),
  }
}

function readExportRecords(filePath) {
  const workbook = XLSX.readFile(filePath)
  const worksheet = workbook.Sheets[workbook.SheetNames[0]]
  const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '', raw: false })
  return parsePickupImportMatrix(matrix)
}

function loadLatestExportRecords(accountId) {
  const accountPrefix = `cainiao-export-${accountId}-`
  const candidates = fs.readdirSync(downloadDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.xlsx?$/i.test(entry.name))
    .filter((entry) => entry.name.startsWith(accountPrefix) || (
      accountId === 'acct_legacy000001' && /^cainiao-export-\d{4}-\d{2}-\d{2}-/.test(entry.name)
    ))
    .map((entry) => ({
      path: path.join(downloadDir, entry.name),
      modifiedAt: fs.statSync(path.join(downloadDir, entry.name)).mtimeMs,
    }))
    .sort((left, right) => right.modifiedAt - left.modifiedAt)

  for (const candidate of candidates) {
    try {
      const records = readExportRecords(candidate.path)
      if (records.length) return records
    } catch {}
  }
  return []
}

function loadLatestEnrichedRecords(accountId) {
  const prefix = `cainiao-enriched-${accountId}-`
  const candidates = fs.readdirSync(downloadDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith(prefix) && /\.xlsx?$/i.test(entry.name))
    .map((entry) => ({
      path: path.join(downloadDir, entry.name),
      modifiedAt: fs.statSync(path.join(downloadDir, entry.name)).mtimeMs,
    }))
    .sort((left, right) => right.modifiedAt - left.modifiedAt)
  for (const candidate of candidates) {
    try {
      const records = readExportRecords(candidate.path)
      if (records.length) return records
    } catch {}
  }
  return []
}

function writeEnrichedExport(accountId, sourceFilePath, records) {
  const fileName = path.basename(sourceFilePath)
  const dateMatch = fileName.match(/(\d{4}-\d{2}-\d{2})-(\d{4}-\d{2}-\d{2})\.[^.]+$/)
  const range = dateMatch ? `${dateMatch[1]}-${dateMatch[2]}` : String(Date.now())
  const targetPath = path.join(downloadDir, `cainiao-enriched-${accountId}-${range}.xlsx`)
  const workbook = XLSX.utils.book_new()
  const worksheet = XLSX.utils.aoa_to_sheet(createEnrichedMatrix(records))
  worksheet['!cols'] = [
    { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 26 }, { wch: 12 },
    { wch: 14 }, { wch: 24 }, { wch: 22 }, { wch: 14 }, { wch: 12 }, { wch: 22 },
  ]
  XLSX.utils.book_append_sheet(workbook, worksheet, '补全包裹数据')
  const temporaryPath = `${targetPath}.tmp.xlsx`
  XLSX.writeFile(workbook, temporaryPath, { bookType: 'xlsx' })
  fs.renameSync(temporaryPath, targetPath)
  try { fs.chmodSync(targetPath, 0o600) } catch {}
  return targetPath
}

// ---------- 无人值守导入 ----------
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

function createRunId() {
  return `run_${crypto.randomBytes(12).toString('hex')}`
}

function createJob(type = 'sync') {
  return {
    id: `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    type,
    status: 'queued',
    stage: '',
    message: '任务已创建，等待执行',
    accountId: '',
    accountIndex: 0,
    accountCount: 0,
    result: null,
    error: '',
  }
}

function updateAccountState(account, patch) {
  const current = getAccount(settings, account.id) || account
  Object.assign(current, patch)
  if (current !== account) Object.assign(account, patch)
  settings = saveSettings(__dirname, settings)
}

function acquireRunLock() {
  const lockPath = path.join(__dirname, 'sync-run.lock')
  const tryCreate = () => {
    const descriptor = fs.openSync(lockPath, 'wx', 0o600)
    fs.writeFileSync(descriptor, `${process.pid}\n${new Date().toISOString()}\n`, 'utf8')
    return () => {
      try { fs.closeSync(descriptor) } catch {}
      try { fs.unlinkSync(lockPath) } catch {}
    }
  }
  try {
    return tryCreate()
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    try {
      const age = Date.now() - fs.statSync(lockPath).mtimeMs
      if (age > 6 * 60 * 60 * 1000) {
        fs.unlinkSync(lockPath)
        return tryCreate()
      }
    } catch (retryError) {
      if (retryError.code !== 'ENOENT') throw retryError
      return tryCreate()
    }
    throw new Error('另一同步进程正在运行，请稍后再试')
  }
}

function writeRunState(summary) {
  const target = path.join(__dirname, 'run-state.json')
  const temporary = `${target}.tmp`
  fs.writeFileSync(temporary, `${JSON.stringify(summary, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temporary, target)
}

async function postSigned(payload, retryCount = 3) {
  if (!settings.device) throw new Error('尚未绑定无人值守同步设备')
  const target = new URL(settings.device.ingestUrl)
  const rawBody = JSON.stringify(payload)
  const requestId = crypto.randomBytes(16).toString('hex')
  const retryDelays = [2000, 5000, 15000, 30000, 60000]
  let lastError

  for (let attempt = 0; attempt <= retryCount; attempt++) {
    const headers = createSignedHeaders(settings.device, target.pathname, rawBody, requestId)
    try {
      const response = await fetch(target, { method: 'POST', headers, body: rawBody, signal: AbortSignal.timeout(60000) })
      const data = await response.json().catch(() => ({}))
      if (response.ok && data.success) return data
      const error = new Error(data.message || `云端导入失败：HTTP ${response.status}`)
      error.status = response.status
      if (response.status === 401 || response.status === 403) throw error
      if (response.status < 500 && response.status !== 409) throw error
      lastError = error
    } catch (error) {
      lastError = error
      if (error.status === 401 || error.status === 403 || (error.status && error.status < 500 && error.status !== 409)) throw error
    }
    if (attempt < retryCount) await delay(retryDelays[Math.min(attempt, retryDelays.length - 1)])
  }
  throw lastError || new Error('云端导入失败')
}

async function uploadRecords(account, runId, records) {
  let insertedCount = 0
  let updatedCount = 0
  let skippedCount = 0
  const retryCount = settings.schedule.retryCount
  for (let index = 0; index < records.length; index += 500) {
    const chunk = records.slice(index, index + 500)
    const response = await postSigned({
      runId,
      batchId: `SYNC_${account.id}_${Date.now()}_${Math.floor(index / 500) + 1}`,
      account: { id: account.id, name: account.name },
      records: chunk,
    }, retryCount)
    insertedCount += Number(response.data?.insertedCount) || 0
    updatedCount += Number(response.data?.updatedCount) || 0
    skippedCount += Number(response.data?.skippedCount) || 0
  }
  return { insertedCount, updatedCount, skippedCount }
}

async function reportRun(summary) {
  if (!settings.device) return
  await postSigned({ kind: 'status', runId: summary.runId, summary }, settings.schedule.retryCount)
}

async function syncOneAccount(account, job, runId, overrides, options) {
  const headless = options.headless === true
  job.accountId = account.id
  job.stage = '登录菜鸟工作台'
  job.message = `${account.name}：检查登录状态`
  let context
  try {
    const launched = await launch(account.id, { headless })
    context = launched.context
    const page = launched.page
    await ensureLogin(page, job, { interactive: options.interactive === true })
    updateAccountState(account, { sessionStatus: 'ready', lastStatus: 'running', lastMessage: '正在同步' })
    job.stage = '查件'
    job.message = `${account.name}：打开查件页`
    await openBillSearch(page)
    job.stage = '导出'
    const filePath = await exportExcel(page, job, { ...overrides, accountId: account.id })
    job.stage = '解析'
    const parsed = await parseExport(filePath, job)
    let records = parsed.records
    let enrichment = { enrichedCount: 0, remainingCount: records.filter((record) => !record.phone || !record.recipientName).length, stoppedCode: '' }
    let enrichedFile = ''
    if (config.enrichmentEnabled !== false) {
      records = mergePreviousContacts(records, loadLatestEnrichedRecords(account.id))
      enrichment.remainingCount = records.filter((record) => !record.phone || !record.recipientName).length
      job.stage = '自动补全姓名和手机号'
      job.message = `${account.name}：准备补全 ${enrichment.remainingCount} 条缺失联系人`
      const enriched = await enrichParcelBatch(page, records, {
        batchSize: config.enrichmentBatchSize,
        delayMs: config.enrichmentDelayMs,
        onProgress: ({ processedCount, batchCount, enrichedCount }) => {
          job.message = `${account.name}：本批补全 ${processedCount} / ${batchCount} 条，成功 ${enrichedCount} 条`
        },
      })
      records = enriched.records
      enrichment = enriched
      enrichedFile = path.basename(writeEnrichedExport(account.id, filePath, records))
    }
    let cloudResult = { insertedCount: 0, updatedCount: 0, skippedCount: 0 }
    if (settings.device) {
      job.stage = '导入云数据库'
      job.message = `${account.name}：上传 ${records.length} 条记录（含补全联系人）`
      cloudResult = await uploadRecords(account, runId, records)
    }
    const finishedAt = new Date().toISOString()
    updateAccountState(account, {
      sessionStatus: 'ready',
      lastStatus: enrichment.stoppedCode ? 'partial' : 'success',
      lastSuccessAt: finishedAt,
      lastMessage: `${settings.device ? `新增 ${cloudResult.insertedCount} 条，更新 ${cloudResult.updatedCount} 条，重复 ${cloudResult.skippedCount} 条` : `解析 ${records.length} 条`}; 补全 ${enrichment.enrichedCount} 条，剩余 ${enrichment.remainingCount} 条${enrichment.stoppedCode ? `（${enrichment.stoppedCode === 'NEEDS_VERIFICATION' ? '需要人工验证' : '已暂停，稍后续跑'}）` : ''}`,
      lastInsertedCount: cloudResult.insertedCount,
      lastSkippedCount: cloudResult.skippedCount,
    })
    return { accountId: account.id, accountName: account.name, status: 'success', total: records.length, enrichedCount: enrichment.enrichedCount, remainingCount: enrichment.remainingCount, enrichedFile, enrichmentStoppedCode: enrichment.stoppedCode, ...cloudResult, records: settings.device ? undefined : records }
  } catch (error) {
    const needsLogin = error?.code === 'NEEDS_LOGIN'
    updateAccountState(account, {
      sessionStatus: needsLogin ? 'needs_login' : account.sessionStatus,
      lastStatus: needsLogin ? 'needs_login' : 'error',
      lastMessage: String(error.message || '同步失败').slice(0, 300),
    })
    return { accountId: account.id, accountName: account.name, status: needsLogin ? 'needs_login' : 'error', message: error.message, insertedCount: 0, updatedCount: 0, skippedCount: 0 }
  } finally {
    if (context) await context.close()
  }
}

async function runSyncJob(job, overrides = {}, options = {}) {
  job.status = 'running'
  const runId = createRunId()
  const startedAt = new Date().toISOString()
  const requestedAccount = options.accountId ? getAccount(settings, options.accountId) : null
  const accounts = requestedAccount ? [requestedAccount] : settings.accounts.filter((account) => account.enabled)
  job.accountCount = accounts.length
  if (!accounts.length) {
    job.status = 'error'
    job.message = '没有启用的菜鸟账号'
    return job
  }
  if (options.unattended && !settings.device) {
    job.status = 'error'
    job.message = '尚未绑定无人值守同步设备'
    return job
  }

  let releaseLock
  try {
    releaseLock = acquireRunLock()
  } catch (error) {
    job.status = 'error'
    job.message = error.message
    return job
  }

  try {
    const results = []
    for (let index = 0; index < accounts.length; index++) {
      job.accountIndex = index + 1
      const result = await syncOneAccount(accounts[index], job, runId, overrides, options)
      results.push(result)
    }

    const successful = results.filter((result) => result.status === 'success')
    const insertedCount = results.reduce((sum, result) => sum + (Number(result.insertedCount) || 0), 0)
    const updatedCount = results.reduce((sum, result) => sum + (Number(result.updatedCount) || 0), 0)
    const skippedCount = results.reduce((sum, result) => sum + (Number(result.skippedCount) || 0), 0)
    const failedCount = results.length - successful.length
    const summary = {
      runId,
      status: successful.length ? (failedCount ? 'partial' : 'success') : 'error',
      startedAt,
      finishedAt: new Date().toISOString(),
      accountCount: results.length,
      succeededCount: successful.length,
      failedCount,
      insertedCount,
      updatedCount,
      skippedCount,
      message: successful.length ? `成功 ${successful.length} 个，失败 ${failedCount} 个` : '所有账号同步失败',
      accounts: results.map(({ records, ...result }) => result),
    }
    writeRunState(summary)
    await reportRun(summary).catch((error) => {
      summary.reportError = String(error.message || error)
    })
    job.status = successful.length ? 'done' : 'error'
    job.stage = '完成'
    job.message = `${summary.message}，新增 ${insertedCount} 条，补全 ${updatedCount} 条，重复 ${skippedCount} 条`
    job.result = {
      ...summary,
      records: settings.device ? undefined : results.flatMap((result) => result.records || []),
    }
    if (job.status === 'error') job.error = results.map((result) => result.message).filter(Boolean).join('；')
    return job
  } finally {
    releaseLock()
  }
}

async function runLoginJob(job, account) {
  job.status = 'running'
  job.stage = '登录菜鸟工作台'
  job.accountId = account.id
  job.message = `${account.name}：请在浏览器中完成登录`
  let releaseLock
  try {
    releaseLock = acquireRunLock()
  } catch (error) {
    job.status = 'error'
    job.message = error.message
    return
  }
  let context
  try {
    const launched = await launch(account.id, { headless: false })
    context = launched.context
    const page = launched.page
    await ensureLogin(page, job, { interactive: true })
    updateAccountState(account, { sessionStatus: 'ready', lastStatus: 'ready', lastMessage: '登录会话已建立' })
    job.status = 'done'
    job.stage = '完成'
    job.message = `${account.name}：登录会话已建立`
    job.result = { accountId: account.id, sessionStatus: 'ready' }
  } catch (error) {
    updateAccountState(account, { sessionStatus: 'needs_login', lastStatus: 'needs_login', lastMessage: error.message })
    job.status = 'error'
    job.message = error.message
    job.error = String(error.stack || error)
  } finally {
    if (context) await context.close()
    releaseLock()
  }
}

async function runParcelQuery(account, phoneSuffix) {
  const normalizedSuffix = validatePhoneSuffix(phoneSuffix)
  let context
  let releaseLock
  try {
    releaseLock = acquireRunLock()
    const launched = await launch(account.id, { headless: false })
    context = launched.context
    const page = launched.page
    await ensureLogin(page, null, { interactive: false })
    await openBillSearch(page)
    const baseRecords = loadLatestExportRecords(account.id)
    const result = await queryCainiaoParcels(page, { phoneSuffix: normalizedSuffix, baseRecords })
    updateAccountState(account, {
      sessionStatus: 'ready',
      lastStatus: account.lastStatus === 'needs_login' ? 'ready' : account.lastStatus,
      lastMessage: `实时查询完成，共 ${result.list.length} 条`,
    })
    return {
      ...result,
      source: 'cainiao-browser',
      accountId: account.id,
      accountName: account.name,
    }
  } catch (error) {
    if (error?.code === 'NEEDS_LOGIN') {
      updateAccountState(account, {
        sessionStatus: 'needs_login',
        lastStatus: 'needs_login',
        lastMessage: '登录会话已失效',
      })
    }
    throw error
  } finally {
    if (context) await context.close()
    if (releaseLock) releaseLock()
  }
}

function applySchedule(schedule) {
  const scriptPath = path.join(__dirname, 'configure-schedule.ps1')
  const result = spawnSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', scriptPath,
    '-NodePath', process.execPath,
    '-AgentScript', path.join(__dirname, 'sync.mjs'),
    '-Time', schedule.time,
    '-Enabled', schedule.enabled ? 'true' : 'false',
  ], { cwd: __dirname, encoding: 'utf8', windowsHide: true, timeout: 30000 })
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || '更新 Windows 计划任务失败').trim())
}

// ---------- 本地同步服务（后台“同步包裹信息”调用） ----------
function isOriginAllowed(req) {
  const origin = req.headers.origin
  return !origin || (config.allowedOrigins || []).includes(origin)
}

function corsHeaders(req) {
  const origin = req.headers.origin
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  }
  if (origin && isOriginAllowed(req)) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

let currentJob = null

function respond(req, res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(req), 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' })
  res.end(body)
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (Buffer.byteLength(body) > maxBytes) throw new Error('请求体超过限制')
  }
  if (!body) return {}
  try { return JSON.parse(body) } catch { throw new Error('请求体不是有效 JSON') }
}

function isJobRunning() {
  return currentJob && (currentJob.status === 'queued' || currentJob.status === 'running')
}

function startJob(job, runner) {
  currentJob = job
  Promise.resolve().then(() => runner(job)).catch((error) => {
    job.status = 'error'
    job.message = error.message
    job.error = String(error.stack || error)
  })
  return job
}

async function startServer() {
  const port = Number(process.env.CAINIAO_SYNC_PORT) || config.serverPort || 8787
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (!isOriginAllowed(req)) return respond(req, res, 403, { success: false, message: '请求来源未授权' })
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req))
      res.end()
      return
    }

    try {
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return respond(req, res, 200, {
          success: true,
          name: 'campus-cainiao-sync-agent',
          version: AGENT_VERSION,
          protocolVersion: PROTOCOL_VERSION,
          deviceBound: Boolean(settings.device),
          accountCount: settings.accounts.length,
          scheduleEnabled: settings.schedule.enabled,
        })
      }
      if (req.method === 'GET' && url.pathname === '/api/settings') {
        return respond(req, res, 200, { success: true, data: publicSettings(settings), job: currentJob })
      }
      const downloadMatch = url.pathname.match(/^\/api\/downloads\/([^/]+)$/)
      if (req.method === 'GET' && downloadMatch) {
        const fileName = decodeURIComponent(downloadMatch[1])
        if (!/^cainiao-enriched-acct_[a-z0-9]{6,64}-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.xlsx$/.test(fileName)) {
          return respond(req, res, 404, { success: false, message: '文件不存在' })
        }
        const filePath = path.join(downloadDir, fileName)
        if (!fs.existsSync(filePath)) return respond(req, res, 404, { success: false, message: '文件不存在' })
        res.writeHead(200, {
          ...corsHeaders(req),
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
          'Content-Length': fs.statSync(filePath).size,
          'Cache-Control': 'no-store',
        })
        fs.createReadStream(filePath).pipe(res)
        return
      }
      if (req.method === 'POST' && url.pathname === '/api/device/bind') {
        if (isJobRunning()) return respond(req, res, 409, { success: false, message: '同步运行中，暂不能绑定设备' })
        const body = await readJsonBody(req)
        const next = saveSettings(__dirname, { ...settings, device: { deviceId: body.deviceId, deviceSecret: body.deviceSecret, ingestUrl: body.ingestUrl } })
        if (!next.device) return respond(req, res, 400, { success: false, message: '设备绑定信息不合法' })
        settings = next
        return respond(req, res, 200, { success: true, data: publicSettings(settings).device, message: '设备绑定成功' })
      }
      if (req.method === 'DELETE' && url.pathname === '/api/device/bind') {
        if (isJobRunning()) return respond(req, res, 409, { success: false, message: '同步运行中，暂不能解除设备绑定' })
        const previous = settings
        const candidate = saveSettings(__dirname, { ...settings, device: null, schedule: { ...settings.schedule, enabled: false } })
        try {
          applySchedule(candidate.schedule)
        } catch (error) {
          saveSettings(__dirname, previous)
          throw error
        }
        settings = candidate
        return respond(req, res, 200, { success: true, message: '本机设备绑定已解除，自动计划已关闭' })
      }
      if (req.method === 'PUT' && url.pathname === '/api/settings/schedule') {
        if (isJobRunning()) return respond(req, res, 409, { success: false, message: '同步运行中，暂不能修改计划' })
        const body = await readJsonBody(req)
        const previous = settings
        const candidate = saveSettings(__dirname, { ...settings, schedule: { ...settings.schedule, ...body } })
        try {
          applySchedule(candidate.schedule)
        } catch (error) {
          saveSettings(__dirname, previous)
          throw error
        }
        settings = candidate
        return respond(req, res, 200, { success: true, data: settings.schedule, message: '自动同步计划已更新' })
      }
      if (req.method === 'POST' && url.pathname === '/api/accounts') {
        if (isJobRunning()) return respond(req, res, 409, { success: false, message: '同步运行中，暂不能新增账号' })
        const body = await readJsonBody(req)
        const account = createAccount(settings, body.name)
        settings = saveSettings(__dirname, settings)
        return respond(req, res, 200, { success: true, data: account, message: '账号已添加，请建立登录会话' })
      }

      const accountMatch = url.pathname.match(/^\/api\/accounts\/(acct_[a-z0-9]{6,64})(?:\/(login|sync|query))?$/)
      if (accountMatch) {
        const [, accountId, action] = accountMatch
        const account = getAccount(settings, accountId)
        if (!account) return respond(req, res, 404, { success: false, message: '账号不存在' })
        if (req.method === 'POST' && action === 'login') {
          if (isJobRunning()) return respond(req, res, 409, { success: false, message: '已有任务正在执行' })
          const job = startJob(createJob('login'), (target) => runLoginJob(target, account))
          return respond(req, res, 200, { success: true, jobId: job.id })
        }
        if (req.method === 'POST' && action === 'sync') {
          if (isJobRunning()) return respond(req, res, 409, { success: false, message: '已有任务正在执行' })
          const body = await readJsonBody(req)
          const job = startJob(createJob('sync'), (target) => runSyncJob(target, body, { accountId, headless: false, interactive: true }))
          return respond(req, res, 200, { success: true, jobId: job.id })
        }
        if (req.method === 'POST' && action === 'query') {
          if (isJobRunning()) return respond(req, res, 409, { success: false, message: '已有任务正在执行' })
          const body = await readJsonBody(req)
          const data = await runParcelQuery(account, body.phoneSuffix)
          return respond(req, res, 200, { success: true, data })
        }
        if (req.method === 'PATCH' && !action) {
          if (isJobRunning()) return respond(req, res, 409, { success: false, message: '同步运行中，暂不能修改账号' })
          const body = await readJsonBody(req)
          if ('name' in body) {
            const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 60)
            if (!name) return respond(req, res, 400, { success: false, message: '账号名称不能为空' })
            account.name = name
          }
          if ('enabled' in body) account.enabled = body.enabled === true
          settings = saveSettings(__dirname, settings)
          return respond(req, res, 200, { success: true, data: account, message: '账号已更新' })
        }
        if (req.method === 'DELETE' && !action) {
          if (isJobRunning()) return respond(req, res, 409, { success: false, message: '同步运行中，暂不能删除账号' })
          if (settings.accounts.length <= 1) return respond(req, res, 400, { success: false, message: '至少保留一个账号' })
          settings.accounts = settings.accounts.filter((item) => item.id !== accountId)
          settings = saveSettings(__dirname, settings)
          if (url.searchParams.get('removeSession') === 'true') {
            const profile = accountProfileDir(__dirname, accountId)
            const profilesRoot = path.resolve(__dirname, 'profiles') + path.sep
            if (path.resolve(profile).startsWith(profilesRoot)) fs.rmSync(profile, { recursive: true, force: true })
          }
          return respond(req, res, 200, { success: true, message: '账号已删除' })
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/sync') {
        if (isJobRunning()) return respond(req, res, 409, { success: false, message: '已有同步任务正在执行，请稍后再试', jobId: currentJob.id })
        const body = await readJsonBody(req)
        const job = startJob(createJob('sync'), (target) => runSyncJob(target, body, { headless: false, interactive: true }))
        return respond(req, res, 200, { success: true, jobId: job.id })
      }
      if (req.method === 'GET' && url.pathname === '/api/jobs/status') {
        return respond(req, res, 200, { success: true, job: currentJob })
      }
      respond(req, res, 404, { success: false, message: 'not found' })
    } catch (error) {
      const status = error?.code === 'NEEDS_LOGIN' ? 401 : error?.code === 'NEEDS_VERIFICATION' ? 409 : 400
      const code = error?.code === 'NEEDS_LOGIN'
        ? 'needs_login'
        : error?.code === 'NEEDS_VERIFICATION' ? 'needs_verification' : 'bad_request'
      respond(req, res, status, { success: false, code, message: error.message || '请求处理失败' })
    }
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`✓ 同步服务已启动: http://127.0.0.1:${port}`)
    console.log(`  已配置 ${settings.accounts.length} 个账号；无人值守设备${settings.device ? '已绑定' : '未绑定'}`)
  })
}

// ---------- 主流程 ----------
const mode = process.argv[2] || 'run'
const cliAccountId = process.argv[3] || settings.accounts[0]?.id
if (mode === 'server') {
  await startServer()
} else if (mode === 'scheduled') {
  const job = createJob('scheduled')
  await runSyncJob(job, { days: settings.schedule.days }, { unattended: true, headless: true, interactive: false })
  console.log(job.message)
  if (job.status !== 'done') process.exitCode = 1
} else if (mode === 'login') {
  const account = getAccount(settings, cliAccountId)
  if (!account) throw new Error('账号不存在')
  const job = createJob('login')
  await runLoginJob(job, account)
  console.log(job.message)
  if (job.status !== 'done') process.exitCode = 1
} else if (mode === 'run') {
  const job = createJob('sync')
  await runSyncJob(job, {}, { accountId: cliAccountId, headless: false, interactive: true })
  console.log(job.message)
  if (job.status !== 'done') process.exitCode = 1
} else {
  const account = getAccount(settings, cliAccountId)
  if (!account) throw new Error('账号不存在')
  const { context, page } = await launch(account.id, { headless: false })
  try {
    await ensureLogin(page, null, { interactive: true })
    if (mode === 'explore') await explore(page)
    else if (mode === 'export-only') {
      await openBillSearch(page)
      await exportExcel(page, null, { accountId: account.id })
    } else throw new Error(`未知运行模式：${mode}`)
  } finally {
    await context.close()
  }
}
