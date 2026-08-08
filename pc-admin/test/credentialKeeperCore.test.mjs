import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const keeperCore = require('../校园小程序前端/cloudfunctions/credential_keeper/core.js')

test('aggregateStationHealth 聚合健康状态', () => {
  const results = [
    { stationId: 'S1', status: 'ok' },
    { stationId: 'S1', status: 'ok' },
    { stationId: 'S1', status: 'fail' },
    { stationId: 'S2', status: 'fail' },
    { stationId: 'S2', status: 'error' },
    { stationId: 'S3', status: 'ok' },
  ]
  const health = keeperCore.aggregateStationHealth(results)
  const s1 = health.find((h) => h.stationId === 'S1')
  const s2 = health.find((h) => h.stationId === 'S2')
  const s3 = health.find((h) => h.stationId === 'S3')
  assert.deepEqual(s1, { stationId: 'S1', total: 3, healthy: 2, isHealthy: true })
  assert.deepEqual(s2, { stationId: 'S2', total: 2, healthy: 0, isHealthy: false })
  assert.deepEqual(s3, { stationId: 'S3', total: 1, healthy: 1, isHealthy: true })
  // 空结果
  assert.deepEqual(keeperCore.aggregateStationHealth([]), [])
  assert.deepEqual(keeperCore.aggregateStationHealth(null), [])
})

test('nextFailState 达到阈值进入冷却', () => {
  assert.deepEqual(keeperCore.nextFailState(0, 5), { consecutiveFails: 1, shouldCooldown: false })
  assert.deepEqual(keeperCore.nextFailState(4, 5), { consecutiveFails: 5, shouldCooldown: true })
  assert.deepEqual(keeperCore.nextFailState(undefined, 5), { consecutiveFails: 1, shouldCooldown: false })
  assert.deepEqual(keeperCore.nextFailState(1, 3), { consecutiveFails: 2, shouldCooldown: false })
  assert.deepEqual(keeperCore.nextFailState(2, 3), { consecutiveFails: 3, shouldCooldown: true })
})
