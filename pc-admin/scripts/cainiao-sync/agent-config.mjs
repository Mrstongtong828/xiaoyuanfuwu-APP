import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const ACCOUNT_ID_PATTERN = /^acct_[a-z0-9]{6,64}$/
const DEFAULT_ACCOUNT_ID = 'acct_legacy000001'

export function createDefaultSettings() {
  return {
    schemaVersion: 1,
    device: null,
    schedule: {
      enabled: false,
      time: '02:00',
      days: 7,
      retryCount: 3,
    },
    accounts: [{
      id: DEFAULT_ACCOUNT_ID,
      name: '默认驿站账号',
      enabled: true,
      sessionStatus: 'unknown',
      lastStatus: 'never',
      lastSuccessAt: '',
      lastMessage: '',
      lastInsertedCount: 0,
      lastSkippedCount: 0,
    }],
  }
}

function normalizeAccount(account) {
  const id = String(account?.id || '')
  if (!ACCOUNT_ID_PATTERN.test(id)) return null
  const name = String(account?.name || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  if (!name) return null
  return {
    id,
    name,
    enabled: account?.enabled !== false,
    sessionStatus: ['unknown', 'ready', 'needs_login'].includes(account?.sessionStatus) ? account.sessionStatus : 'unknown',
    lastStatus: String(account?.lastStatus || 'never').slice(0, 30),
    lastSuccessAt: String(account?.lastSuccessAt || '').slice(0, 40),
    lastMessage: String(account?.lastMessage || '').slice(0, 300),
    lastInsertedCount: Math.max(0, Number(account?.lastInsertedCount) || 0),
    lastSkippedCount: Math.max(0, Number(account?.lastSkippedCount) || 0),
  }
}

function normalizeSchedule(schedule) {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(schedule?.time || '')) ? schedule.time : '02:00'
  return {
    enabled: schedule?.enabled === true,
    time,
    days: Math.max(1, Math.min(31, Number(schedule?.days) || 7)),
    retryCount: Math.max(0, Math.min(5, Number(schedule?.retryCount) || 3)),
  }
}

function normalizeDevice(device) {
  if (!device || typeof device !== 'object') return null
  const deviceId = String(device.deviceId || '')
  const deviceSecret = String(device.deviceSecret || '')
  let ingestUrl
  try {
    ingestUrl = new URL(String(device.ingestUrl || '')).toString()
  } catch {
    return null
  }
  if (!/^psd_[a-f0-9]{24}$/.test(deviceId) || deviceSecret.length < 32 || !ingestUrl.startsWith('https://')) return null
  return { deviceId, deviceSecret, ingestUrl }
}

export function normalizeSettings(value) {
  const defaults = createDefaultSettings()
  const accounts = Array.isArray(value?.accounts)
    ? value.accounts.map(normalizeAccount).filter(Boolean).slice(0, 8)
    : []
  return {
    schemaVersion: 1,
    device: normalizeDevice(value?.device),
    schedule: normalizeSchedule(value?.schedule),
    accounts: accounts.length ? accounts : defaults.accounts,
  }
}

export function loadSettings(rootDir) {
  const settingsPath = path.join(rootDir, 'settings.json')
  if (!fs.existsSync(settingsPath)) {
    const settings = createDefaultSettings()
    saveSettings(rootDir, settings)
    return settings
  }
  try {
    return normalizeSettings(JSON.parse(fs.readFileSync(settingsPath, 'utf8')))
  } catch {
    throw new Error(`本地配置损坏，请检查 ${settingsPath}`)
  }
}

export function saveSettings(rootDir, settings) {
  const settingsPath = path.join(rootDir, 'settings.json')
  const temporaryPath = `${settingsPath}.tmp`
  const normalized = normalizeSettings(settings)
  fs.writeFileSync(temporaryPath, `${JSON.stringify(normalized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temporaryPath, settingsPath)
  return normalized
}

export function publicSettings(settings) {
  return {
    schemaVersion: settings.schemaVersion,
    device: settings.device ? { deviceId: settings.device.deviceId, bound: true, ingestUrl: settings.device.ingestUrl } : { bound: false },
    schedule: { ...settings.schedule },
    accounts: settings.accounts.map((account) => ({ ...account })),
  }
}

export function createAccount(settings, name) {
  if (settings.accounts.length >= 8) throw new Error('最多配置 8 个菜鸟账号')
  const normalizedName = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  if (!normalizedName) throw new Error('请填写账号名称')
  const account = {
    id: `acct_${crypto.randomBytes(8).toString('hex')}`,
    name: normalizedName,
    enabled: true,
    sessionStatus: 'unknown',
    lastStatus: 'never',
    lastSuccessAt: '',
    lastMessage: '',
    lastInsertedCount: 0,
    lastSkippedCount: 0,
  }
  settings.accounts.push(account)
  return account
}

export function getAccount(settings, accountId) {
  if (!ACCOUNT_ID_PATTERN.test(String(accountId || ''))) return null
  return settings.accounts.find((account) => account.id === accountId) || null
}

export function accountProfileDir(rootDir, accountId) {
  if (!ACCOUNT_ID_PATTERN.test(String(accountId || ''))) throw new Error('账号 ID 不合法')
  if (accountId === DEFAULT_ACCOUNT_ID && fs.existsSync(path.join(rootDir, '.profile'))) {
    return path.join(rootDir, '.profile')
  }
  return path.join(rootDir, 'profiles', accountId)
}

export { ACCOUNT_ID_PATTERN, DEFAULT_ACCOUNT_ID }
