const crypto = require('crypto')

const DEVICE_ID_PATTERN = /^psd_[a-f0-9]{24}$/
const REQUEST_ID_PATTERN = /^[a-f0-9]{32}$/

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function deriveDeviceSecret(masterKey, deviceId, keyVersion = 1) {
  if (String(masterKey || '').length < 32) throw new Error('同步设备主密钥未配置')
  if (!DEVICE_ID_PATTERN.test(deviceId)) throw new Error('设备 ID 不合法')
  return crypto
    .createHmac('sha256', masterKey)
    .update(`device:v${keyVersion}:${deviceId}`, 'utf8')
    .digest('base64url')
}

function buildCanonicalRequest({ method, path, deviceId, timestamp, requestId, rawBody }) {
  return [
    String(method || '').toUpperCase(),
    String(path || '/'),
    deviceId,
    String(timestamp),
    requestId,
    sha256(rawBody),
  ].join('\n')
}

function signRequest(deviceSecret, input) {
  return crypto
    .createHmac('sha256', deviceSecret)
    .update(buildCanonicalRequest(input), 'utf8')
    .digest('base64url')
}

function timingSafeEqualText(left, right) {
  const leftBuffer = Buffer.from(String(left || ''), 'utf8')
  const rightBuffer = Buffer.from(String(right || ''), 'utf8')
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer)
}

function requestDocumentId(deviceId, requestId) {
  return sha256(`${deviceId}:${requestId}`)
}

module.exports = {
  DEVICE_ID_PATTERN,
  REQUEST_ID_PATTERN,
  buildCanonicalRequest,
  deriveDeviceSecret,
  requestDocumentId,
  sha256,
  signRequest,
  timingSafeEqualText,
}
