import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  accountProfileDir,
  createAccount,
  createDefaultSettings,
  normalizeSettings,
  publicSettings,
  saveSettings,
} from '../scripts/cainiao-sync/agent-config.mjs'

test('normalizes invalid schedule and account fields to safe defaults', () => {
  const settings = normalizeSettings({
    schedule: { enabled: 'yes', time: '25:90', days: 999, retryCount: -2 },
    accounts: [{ id: 'bad', name: '' }],
    device: { deviceId: 'bad', deviceSecret: 'short', ingestUrl: 'http://example.test' },
  })

  assert.deepEqual(settings.schedule, { enabled: false, time: '02:00', days: 31, retryCount: 0 })
  assert.equal(settings.device, null)
  assert.equal(settings.accounts.length, 1)
  assert.equal(settings.accounts[0].id, 'acct_legacy000001')
})

test('public settings redact the device secret', () => {
  const settings = createDefaultSettings()
  settings.device = {
    deviceId: 'psd_0123456789abcdef01234567',
    deviceSecret: 'this-is-a-secret-with-more-than-32-characters',
    ingestUrl: 'https://example.test/api/pickup-sync',
  }

  const result = publicSettings(settings)
  assert.equal(result.device.bound, true)
  assert.equal(result.device.deviceId, settings.device.deviceId)
  assert.equal(JSON.stringify(result).includes(settings.device.deviceSecret), false)
})

test('account creation validates names and enforces the eight-account limit', () => {
  const settings = createDefaultSettings()
  assert.throws(() => createAccount(settings, '   '), /请填写账号名称/)
  while (settings.accounts.length < 8) createAccount(settings, `驿站 ${settings.accounts.length + 1}`)
  assert.throws(() => createAccount(settings, '第九个账号'), /最多配置 8 个/)
})

test('settings are saved atomically and legacy profile remains compatible', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cainiao-agent-config-'))
  try {
    fs.mkdirSync(path.join(rootDir, '.profile'))
    const settings = saveSettings(rootDir, createDefaultSettings())
    assert.equal(JSON.parse(fs.readFileSync(path.join(rootDir, 'settings.json'), 'utf8')).schemaVersion, 1)
    assert.equal(fs.existsSync(path.join(rootDir, 'settings.json.tmp')), false)
    assert.equal(accountProfileDir(rootDir, settings.accounts[0].id), path.join(rootDir, '.profile'))
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true })
  }
})
