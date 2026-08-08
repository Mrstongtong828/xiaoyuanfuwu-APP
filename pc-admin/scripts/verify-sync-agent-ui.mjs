import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { chromium } from './cainiao-sync/node_modules/playwright-core/index.mjs'

const baseUrl = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:4174'
const outputDir = path.resolve('output')
mkdirSync(outputDir, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true })

async function openPickup(viewport, agentOnline) {
  const context = await browser.newContext({ viewport })
  await context.addInitScript(() => {
    localStorage.setItem('dataSourceMode', 'mock')
    localStorage.setItem('token', 'visual-test-token')
    localStorage.setItem('userInfo', JSON.stringify({ id: 1, username: 'admin', nickname: '管理员', roles: ['admin'] }))
    window.__copiedText = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => { window.__copiedText = text } },
    })
  })
  const errors = []
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))

  await page.route(`${baseUrl}/api/**`, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { list: [], total: 0, source: 'none' } }),
  }))

  await page.route('http://127.0.0.1:8787/api/health', async (route) => {
    if (!agentOnline) return route.fulfill({ status: 204 })
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': baseUrl },
      body: JSON.stringify({ success: true, version: '3.2.0', protocolVersion: 5 }),
    })
  })

  await page.route('http://127.0.0.1:8787/api/settings', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': baseUrl },
    body: JSON.stringify({
      success: true,
      data: {
        device: { bound: true, deviceId: 'psd_0123456789abcdef01234567', ingestUrl: `${baseUrl}/api/pickup-sync` },
        schedule: { enabled: true, time: '02:00', days: 7, retryCount: 3 },
        accounts: [
          { id: 'acct_legacy000001', name: '一号驿站', enabled: true, sessionStatus: 'ready', lastStatus: 'success', lastMessage: '新增 12 条', lastInsertedCount: 12, lastSkippedCount: 2 },
          { id: 'acct_0123456789abcdef', name: '这是一个用于验证长文本不会溢出的菜鸟驿站账号名称', enabled: true, sessionStatus: 'needs_login', lastStatus: 'needs_login', lastMessage: '登录已失效' },
        ],
      },
    }),
  }))

  await page.route('http://127.0.0.1:8787/api/accounts/acct_legacy000001/query', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': baseUrl },
    body: JSON.stringify({
      success: true,
      data: {
        source: 'cainiao-browser',
        accountId: 'acct_legacy000001',
        accountName: '一号驿站',
        totalMatches: 1,
        truncated: false,
        list: [{
          mailNo: 'YT0000123456',
          recipientName: '测试收件人',
          phone: '13900008000',
          phoneSuffix: '8000',
          pickupCode: 'A-123456',
          shelfNo: 'A-12',
          lockerLocation: 'A-12',
          expressCompany: '测试快递',
          excelMatchStatus: 'matched',
        }],
      },
    }),
  }))

  await page.route('http://127.0.0.1:8787/api/sync', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': baseUrl },
    body: JSON.stringify({ success: true, jobId: 'job_synthetic' }),
  }))

  await page.route('http://127.0.0.1:8787/api/jobs/status', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': baseUrl },
    body: JSON.stringify({
      success: true,
      job: {
        status: 'done',
        stage: '完成',
        message: '自动补全完成',
        result: {
          insertedCount: 0,
          updatedCount: 1,
          skippedCount: 1,
          accounts: [{
            accountName: '一号驿站',
            enrichedFile: 'cainiao-enriched-acct_legacy000001-2026-08-01-2026-08-08.xlsx',
          }],
        },
      },
    }),
  }))

  await page.goto(`${baseUrl}/pickup?v=${Date.now()}`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '同步包裹信息' }).click()
  await page.locator('.sync-agent-status').waitFor()
  await page.waitForTimeout(250)
  return { context, page, errors }
}

try {
  const desktop = await openPickup({ width: 1440, height: 1000 }, true)
  await desktop.page.getByText('已运行', { exact: true }).waitFor()
  assert.equal(await desktop.page.getByText('v3.2.0', { exact: true }).count(), 1)
  assert.equal(await desktop.page.getByRole('link', { name: '下载安装包' }).count(), 0)
  assert.equal(
    await desktop.page.getByText('建立登录时会弹出 Chrome，请在窗口中手动完成菜鸟账号登录。', { exact: true }).count(),
    1,
  )
  await desktop.page.getByRole('button', { name: '同步全部账号', exact: true }).click()
  const enrichedDownload = desktop.page.getByRole('link', { name: '一号驿站', exact: true })
  await enrichedDownload.waitFor()
  assert.equal(
    await enrichedDownload.getAttribute('href'),
    'http://127.0.0.1:8787/api/downloads/cainiao-enriched-acct_legacy000001-2026-08-01-2026-08-08.xlsx',
  )
  await desktop.page.locator('.el-dialog__headerbtn').click()
  await desktop.page.getByRole('tab', { name: '菜鸟对接' }).click()
  await desktop.page.locator('.cainiao-query-account').getByText('一号驿站', { exact: true }).waitFor()
  await desktop.page.getByPlaceholder('输入手机号后 4 位或运单号').fill('8000')
  await desktop.page.getByRole('button', { name: '查询', exact: true }).click()
  await desktop.page.getByText('测试收件人', { exact: true }).waitFor()
  assert.equal(await desktop.page.getByText('139****8000', { exact: true }).count(), 1)
  assert.equal(await desktop.page.getByText('YT0000123456', { exact: true }).count(), 1)
  assert.equal(await desktop.page.getByText('已合并', { exact: true }).count(), 1)
  assert.deepEqual(desktop.errors, [])
  await desktop.page.screenshot({ path: path.join(outputDir, 'sync-agent-desktop.png'), fullPage: true })
  await desktop.context.close()

  const mobileReady = await openPickup({ width: 390, height: 844 }, true)
  await mobileReady.page
    .getByText('建立登录时会弹出 Chrome，请在窗口中手动完成菜鸟账号登录。', { exact: true })
    .waitFor()
  assert.ok((await mobileReady.page.locator('.sidebar').boundingBox()).width <= 64)
  const mobileDialogBox = await mobileReady.page.locator('.el-dialog').boundingBox()
  const credentialsBox = await mobileReady.page.locator('.sync-login-credentials').boundingBox()
  assert.ok(mobileDialogBox)
  assert.ok(credentialsBox)
  assert.ok(credentialsBox.x >= mobileDialogBox.x)
  assert.ok(credentialsBox.x + credentialsBox.width <= mobileDialogBox.x + mobileDialogBox.width)
  await mobileReady.page.locator('.el-dialog__headerbtn').click()
  await mobileReady.page.getByRole('tab', { name: '菜鸟对接' }).click()
  const queryAccountBox = await mobileReady.page.locator('.cainiao-query-account').boundingBox()
  const queryInputBox = await mobileReady.page.locator('.cainiao-query-input').boundingBox()
  assert.ok(queryAccountBox && queryAccountBox.x >= 0 && queryAccountBox.x + queryAccountBox.width <= 390)
  assert.ok(queryInputBox && queryInputBox.x >= 0 && queryInputBox.x + queryInputBox.width <= 390)
  assert.deepEqual(mobileReady.errors, [])
  await mobileReady.page.screenshot({ path: path.join(outputDir, 'sync-agent-mobile-ready.png'), fullPage: true })
  await mobileReady.context.close()

  const mobile = await openPickup({ width: 390, height: 844 }, false)
  await mobile.page.getByText('未运行', { exact: true }).waitFor()
  const download = mobile.page.getByRole('link', { name: '下载安装包' })
  const downloadUrl = `${baseUrl}/downloads/cainiao-sync-agent.zip?v=3.2.0`
  assert.equal(await download.getAttribute('href'), downloadUrl)
  const zipResponse = await mobile.context.request.get(downloadUrl)
  assert.equal(zipResponse.status(), 200)
  assert.ok((await zipResponse.body()).length > 10000)
  assert.deepEqual(mobile.errors, [])

  const dialogBox = await mobile.page.locator('.el-dialog').boundingBox()
  assert.ok(dialogBox)
  assert.ok(dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 390)
  await mobile.page.screenshot({ path: path.join(outputDir, 'sync-agent-mobile.png'), fullPage: true })
  await mobile.context.close()

  console.log('Verified desktop ready state, mobile offline state, download artifact, and console errors.')
} finally {
  await browser.close()
}
