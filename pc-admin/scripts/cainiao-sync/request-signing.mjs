import crypto from 'node:crypto'

export const DEVICE_ID_PATTERN = /^psd_[a-f0-9]{24}$/
export const REQUEST_ID_PATTERN = /^[a-f0-9]{32}$/

export function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function buildCanonicalRequest({ method, path, deviceId, timestamp, requestId, rawBody }) {
  return [
    String(method || '').toUpperCase(),
    String(path || '/'),
    deviceId,
    String(timestamp),
    requestId,
    sha256(rawBody),
  ].join('\n')
}

export function signRequest(deviceSecret, input) {
  return crypto
    .createHmac('sha256', deviceSecret)
    .update(buildCanonicalRequest(input), 'utf8')
    .digest('base64url')
}

export function createSignedHeaders(device, urlPath, rawBody, requestId = crypto.randomBytes(16).toString('hex'), timestamp = Date.now()) {
  if (!DEVICE_ID_PATTERN.test(String(device?.deviceId || ''))) throw new Error('同步设备尚未正确绑定')
  if (!String(device?.deviceSecret || '')) throw new Error('同步设备密钥缺失')
  const input = {
    method: 'POST',
    path: urlPath,
    deviceId: device.deviceId,
    timestamp: String(timestamp),
    requestId,
    rawBody,
  }
  return {
    'Content-Type': 'application/json',
    'X-Sync-Device': device.deviceId,
    'X-Sync-Timestamp': input.timestamp,
    'X-Sync-Request-Id': requestId,
    'X-Sync-Signature': signRequest(device.deviceSecret, input),
  }
}
