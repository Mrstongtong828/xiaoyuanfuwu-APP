import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createSignedHeaders } from './cainiao-sync/request-signing.mjs'

const envId = process.env.CLOUDBASE_ENV_ID || 'cloudbase-d8gtw42z6fee2ec90'
const adminUid = process.env.PICKUP_ADMIN_UID || '2084105853846872065'
const endpoint = process.env.PICKUP_SYNC_ENDPOINT
  || 'https://cloudbase-d8gtw42z6fee2ec90-1457758018.ap-shanghai.app.tcloudbase.com/api/pickup-sync'

let deviceSecret = ''

function sanitize(value) {
  return deviceSecret ? String(value).replaceAll(deviceSecret, '[REDACTED]') : String(value)
}

function invokePickup(action, data) {
  const params = JSON.stringify({ action, data, __adminUid: adminUid })
  const paramsPath = path.join(os.tmpdir(), `pickup-sync-invoke-${crypto.randomBytes(8).toString('hex')}.json`)
  fs.writeFileSync(paramsPath, params, { encoding: 'utf8', mode: 0o600 })
  const cliArgs = [
    '--yes', '--package', '@cloudbase/cli', 'tcb', '--env-id', envId,
    'fn', 'invoke', 'pickup', '-d', `@${paramsPath}`, '--json',
  ]
  const executable = process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : 'npx'
  const args = process.platform === 'win32' ? ['/d', '/s', '/c', 'npx.cmd', ...cliArgs] : cliArgs
  try {
    const result = spawnSync(executable, args, { encoding: 'utf8', windowsHide: true })
    if (result.status !== 0) {
      throw new Error(sanitize(result.error?.message || result.stderr || result.stdout || `${action} 调用失败`))
    }
    const raw = `${result.stdout || ''}\n${result.stderr || ''}`
    const start = raw.indexOf('{')
    if (start < 0) throw new Error(`${action} 未返回 JSON`)
    return JSON.parse(raw.slice(start))
  } finally {
    fs.rmSync(paramsPath, { force: true })
  }
}

function findProperty(value, key) {
  if (typeof value === 'string' && /^[\[{]/.test(value.trim())) {
    try { return findProperty(JSON.parse(value), key) } catch { return undefined }
  }
  if (!value || typeof value !== 'object') return undefined
  if (Object.prototype.hasOwnProperty.call(value, key)) return value[key]
  for (const child of Object.values(value)) {
    const found = findProperty(child, key)
    if (found !== undefined) return found
  }
  return undefined
}

async function post(rawBody, device, overrides = {}) {
  const headers = createSignedHeaders(device, '/api/pickup-sync', rawBody, overrides.requestId, overrides.timestamp)
  return fetch(endpoint, { method: 'POST', headers, body: rawBody })
}

let deviceId = ''
let revoked = false

try {
  const created = invokePickup('syncDeviceCreate', { name: '部署验收临时设备' })
  deviceId = String(findProperty(created, 'deviceId') || '')
  deviceSecret = String(findProperty(created, 'deviceSecret') || '')
  if (!deviceId || !deviceSecret) {
    throw new Error(`syncDeviceCreate 返回缺少设备字段: ${sanitize(JSON.stringify(created))}`)
  }
  assert.match(deviceId, /^psd_[a-f0-9]{24}$/)
  assert.ok(deviceSecret.length >= 32)

  const oversized = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'x'.repeat(1024 * 1024 + 1),
  })
  assert.equal(oversized.status, 413)

  const expiredBody = '{}'
  const expired = await post(expiredBody, { deviceId, deviceSecret }, {
    requestId: crypto.randomBytes(16).toString('hex'),
    timestamp: Date.now() - 10 * 60 * 1000,
  })
  assert.equal(expired.status, 401)

  const rawBody = JSON.stringify({
    kind: 'status',
    runId: `run_deploycheck${Date.now()}`,
    summary: {
      status: 'success',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      accountCount: 0,
      succeededCount: 0,
      failedCount: 0,
      insertedCount: 0,
      skippedCount: 0,
      message: 'deployment verification',
    },
  })
  const requestId = crypto.randomBytes(16).toString('hex')
  const timestamp = Date.now()
  const first = await post(rawBody, { deviceId, deviceSecret }, { requestId, timestamp })
  assert.equal(first.status, 200)
  assert.equal((await first.json()).success, true)

  const replay = await post(rawBody, { deviceId, deviceSecret }, { requestId, timestamp })
  assert.equal(replay.status, 200)
  assert.equal((await replay.json()).replayed, true)

  invokePickup('syncDeviceRevoke', { deviceId })
  revoked = true
  const afterRevoke = await post(rawBody, { deviceId, deviceSecret }, {
    requestId: crypto.randomBytes(16).toString('hex'),
    timestamp: Date.now(),
  })
  assert.equal(afterRevoke.status, 401)

  console.log('Cloud verification passed: 413 limit, expired signature, valid signature, replay, and revocation.')
} finally {
  if (deviceId && !revoked) {
    try { invokePickup('syncDeviceRevoke', { deviceId }) } catch (error) { console.error(sanitize(error.message)) }
  }
  deviceSecret = ''
}
