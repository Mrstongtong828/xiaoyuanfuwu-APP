// cloudfunctions/credential_keeper/core.js
// 凭证健康检查 · 纯逻辑（可本地单测）
// 聚合驿站健康状态、连续失败冷却判定等纯函数放这里，index.js 负责数据库编排。

// 聚合各驿站健康状态：健康 = 至少 1 条通过且通过率 >= 50%
function aggregateStationHealth(results) {
  const map = {}
  for (const r of results || []) {
    if (!r || !r.stationId) continue
    if (!map[r.stationId]) map[r.stationId] = { total: 0, healthy: 0 }
    map[r.stationId].total += 1
    if (r.status === 'ok') map[r.stationId].healthy += 1
  }
  return Object.entries(map).map(([stationId, stats]) => ({
    stationId,
    total: stats.total,
    healthy: stats.healthy,
    isHealthy: stats.healthy > 0 && stats.healthy / stats.total >= 0.5,
  }))
}

// 连续失败 +1 后的状态：达到阈值进入冷却
function nextFailState(currentFails, threshold) {
  const next = (Number(currentFails) || 0) + 1
  return {
    consecutiveFails: next,
    shouldCooldown: next >= (Number(threshold) || 5),
  }
}

module.exports = { aggregateStationHealth, nextFailState }
