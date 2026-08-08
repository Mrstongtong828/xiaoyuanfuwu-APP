import test from 'node:test'
import assert from 'node:assert/strict'
import { createSignedHeaders, sha256, signRequest } from '../scripts/cainiao-sync/request-signing.mjs'
import cloudSigning from '../校园小程序前端/cloudfunctions/pickupSyncIngest/signature.cjs'

const masterKey = '0123456789abcdef0123456789abcdef'
const deviceId = 'psd_0123456789abcdef01234567'
const timestamp = '1785945600000'
const requestId = '0123456789abcdef0123456789abcdef'
const rawBody = JSON.stringify({ kind: 'status' })
const input = { method: 'POST', path: '/api/pickup-sync', deviceId, timestamp, requestId, rawBody }

test('local and cloud signing implementations share a fixed vector', () => {
  const deviceSecret = cloudSigning.deriveDeviceSecret(masterKey, deviceId, 1)
  assert.equal(deviceSecret, 'Mqe_eiulkDp2RpgGnN_kmpqy-osap9zE6tqmXX4RC68')
  assert.equal(signRequest(deviceSecret, input), 'imujb8aBKNkiYF_G9Bbss0YU_GQB-zHS-RumdSuSFUc')
  assert.equal(cloudSigning.signRequest(deviceSecret, input), signRequest(deviceSecret, input))
  assert.equal(cloudSigning.requestDocumentId(deviceId, requestId), 'ddae7301e50ccddac68143052dcb977a60675e0e0dd084a7cd599b4a2c7416a0')
  assert.equal(sha256(rawBody), cloudSigning.sha256(rawBody))
})

test('signed headers never expose the device secret', () => {
  const deviceSecret = cloudSigning.deriveDeviceSecret(masterKey, deviceId, 1)
  const headers = createSignedHeaders({ deviceId, deviceSecret }, '/api/pickup-sync', rawBody, requestId, Number(timestamp))
  assert.equal(headers['X-Sync-Signature'], 'imujb8aBKNkiYF_G9Bbss0YU_GQB-zHS-RumdSuSFUc')
  assert.equal(JSON.stringify(headers).includes(deviceSecret), false)
})
