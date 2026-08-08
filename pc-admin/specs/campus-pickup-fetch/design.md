# 多驿站抓取架构技术设计

## 1. 架构结论

采用「凭证池管理 + 策略路由 + 抓取执行器」三层结构：

1. **凭证池层**：`station_credentials` 集合管理多驿站 Cookie，支持健康检查、过期拦截、冷却降级。
2. **路由层**：根据地理位置/权重/健康度选择最优驿站，失败自动切换备用通道。
3. **执行层**：`fetch_proxy` 云函数封装第三方接口抓取逻辑，结果归一化后写入 `pickup` 集合。

现有 `pickup` 云函数保留作为统一入口，新增 `fetchQuery` action 委托给 `fetch_proxy`，不影响现有菜鸟 TOP API 通道。

```mermaid
sequenceDiagram
    participant User as 小程序用户
    participant Pickup as pickup 云函数
    participant Router as 路由策略器
    participant FetchProxy as fetch_proxy 云函数
    participant Keeper as credential_keeper 云函数
    participant ThirdParty as 第三方驿站接口
    participant DB as CloudBase 数据库

    User->>Pickup: 查询取件码（手机尾号）
    Pickup->>Router: 选择最优驿站
    Router->>DB: 读取可用凭证池
    DB-->>Router: 返回健康凭证列表
    Router-->>Pickup: 返回首选驿站凭证
    Pickup->>FetchProxy: 委托抓取任务
    FetchProxy->>ThirdParty: 携带 Cookie 模拟请求
    ThirdParty-->>FetchProxy: 返回取件数据
    FetchProxy->>DB: 写入 pickup 集合（带来源标记）
    FetchProxy-->>Pickup: 返回归一化结果
    Pickup-->>User: 返回取件码列表

    Note over Keeper: 每 30 分钟触发一次
    Keeper->>DB: 批量验证所有凭证
    Keeper->>ThirdParty: 测试请求（验证 Cookie 有效性）
    ThirdParty-->>Keeper: 返回验证结果
    Keeper->>DB: 更新凭证健康状态 + 告警
```

## 2. 模块边界

### 2.1 fetch_proxy 云函数

负责第三方驿站接口的模拟抓取和结果归一化：

- **CookieManager**：从 `station_credentials` 凭证池获取可用 Cookie，上报使用结果。
- **FetchExecutor**：封装 HTTPS 请求逻辑（User-Agent、Referer、超时控制）。
- **ResultParser**：解析 HTML/JSON 响应，提取关键字段（取件码、快递公司、货架号）。
- **ResultNormalizer**：归一化字段命名，写入 `pickup` 集合（source: 'fetch'）。

关键风险控制：

- 单次请求超时 10s，整体链路超时 20s。
- 连续失败 3 次的凭证进入冷却状态，不再尝试。
- 请求特征随机化（User-Agent 轮换、随机延迟 2-5s）。

> **P1 实现说明**：核心逻辑已拆分为 core.js（纯逻辑，可本地单测）+ index.js（云函数入口）。
> etch_proxy 新增 ction='verify' 供 credential_keeper 定时验证指定凭证（不写 pickup 集合、不上报使用量）。
> FETCH_MOCK=1 或驿站文档 etchMock=true 时返回模拟数据，便于端到端联调（勿在生产开启）。
> 第三方接口地址优先级：stations.fetchUrl > 环境变量 FETCH_STATION_URL > 默认值。

### 2.2 credential_keeper 云函数

定时触发器（每 30 分钟）执行凭证健康检查：

- 批量获取所有 `status: 'active'` 的凭证。
- 执行最小化验证请求（查询已知存在的手机号）。
- 更新 `isValid`、`consecutiveFails`、`lastVerifyAt`。
- 连续失败 ≥ 5 次触发订阅消息告警。

### 2.3 pickup 云函数扩展

在现有 `pickup` 云函数中新增 `fetchQuery` action：

```javascript
case 'fetchQuery': {
  const { phoneSuffix, stationId } = data
  // 1. 优先查本地缓存（< 500ms）
  const localResult = await queryLocalCache(phoneSuffix)
  if (localResult.length > 0) return success({ list: localResult, source: 'cache' })

  // 2. 委托 fetch_proxy 执行抓取
  const fetchResult = await callFunction('fetch_proxy', { phoneSuffix, stationId })
  return success({ list: fetchResult.data, source: 'fetch' })
}
```

现有 `queryByPhoneSuffix`、`cainiaoQuery` 等 action 保持不变。

## 3. 数据模型

### 3.1 `stations` 驿站配置

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | `stationId` |
| `name` | string | 驿站名称（如"菜鸟驿站·东门店"） |
| `logo` | string | 驿站 Logo URL（可选） |
| `status` | string | `active` / `inactive` |
| `priority` | number | 路由优先级（数字越小越优先） |
| `location` | object | 地理位置 `{ lat, lng }`（用于距离排序） |
| `isHealthy` | boolean | 凭证池健康状态（所有凭证失效时为 false） |
| `fetchUrl` | string | 第三方驿站抓取接口地址（可选，默认菜鸟工作台 billSearch.htm） |
| `fetchExtraParams` | object | 抓取请求固定附加参数（可选） |
| `fetchParamMap` | object | 请求参数名映射（可选，如 `{ phoneSuffix: 'mobileSuffix' }`） |
| `fetchMock` | boolean | 联调模式：true 时返回模拟数据（勿在生产开启） |
| `createdAt` | date | 创建时间 |
| `updatedAt` | date | 更新时间 |

### 3.2 `station_credentials` 凭证池

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | `cred_<stationId>_<index>` |
| `stationId` | string | 所属驿站 ID |
| `stationName` | string | 驿站名称（冗余，方便查询） |
| `cookie` | string | 加密后的完整 Cookie（AES-256-GCM） |
| `csrfToken` | string | CSRF Token（如果需要） |
| `cookieExpireAt` | date | Cookie 过期时间（从响应头解析） |
| `isValid` | boolean | 当前是否有效 |
| `lastVerifyAt` | date | 最近验证时间 |
| `lastVerifyResult` | string | `ok` / `fail` / `warning` |
| `consecutiveFails` | number | 连续失败次数 |
| `lastFailAt` | date | 最近失败时间 |
| `lastFailReason` | string | 失败原因 |
| `todayRequests` | number | 今日请求次数 |
| `totalRequests` | number | 总请求次数 |
| `weight` | number | 路由权重（默认 10） |
| `status` | string | `active` / `cooldown` / `disabled` |
| `createdAt` | date | 创建时间 |
| `updatedAt` | date | 更新时间 |

### 3.3 `fetch_logs` 抓取审计日志

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | 自动生成 |
| `stationId` | string | 驿站 ID |
| `credentialId` | string | 使用的凭证 ID |
| `action` | string | `fetch` / `verify` / `cleanup` |
| `input` | string | 输入参数（手机尾号/运单号） |
| `status` | string | `success` / `fail` / `timeout` |
| `durationMs` | number | 耗时（毫秒） |
| `resultCount` | number | 返回结果数量 |
| `errorMessage` | string | 错误信息（失败时） |
| `createdAt` | date | 创建时间 |

### 3.4 现有 `pickup` 集合扩展

抓取来源新增字段：

- `source: "fetch"` （区别于现有的 `import` / `cainiao`）
- `fetchStationId: "<stationId>"`
- `fetchCredentialId: "<credentialId>"`
- `fetchExpireAt: date` （抓取数据缓存过期时间，建议 7 天）

## 4. 云端安全设计

### 4.1 Cookie 加密存储

使用 AES-256-GCM 加密 Cookie：

```javascript
const crypto = require('crypto')
const ALGORITHM = 'aes-256-gcm'
const KEY = Buffer.from(process.env.COOKIE_ENCRYPTION_KEY, 'hex')  // 32 字节

function encryptCookie(plaintext) {
  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`
}

function decryptCookie(ciphertext) {
  const [ivHex, authTagHex, dataHex] = ciphertext.split(':')
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    KEY,
    Buffer.from(ivHex, 'hex')
  )
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'))
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final()
  ])
  return decrypted.toString('utf8')
}
```

加密密钥通过环境变量 `COOKIE_ENCRYPTION_KEY` 传入，只存在于云函数环境变量中。

### 4.2 凭证验证策略

验证请求采用最小化查询体：

```javascript
// P1 实现：验证委托给 fetch_proxy 的 verify action（避免双端重复实现加解密与 HTTP 抓取）
// const result = await cloud.callFunction({
//   name: 'fetch_proxy',
//   data: { action: 'verify', stationId: cred.stationId, credentialId: cred._id, phoneSuffix: testPhoneSuffix }
// })
async function verifyCredential(cred) {
  try {
    // 使用一个已知存在的测试手机号（如管理员自己的号）
    const testPhoneSuffix = '0000'
    const result = await fetchPackage(testPhoneSuffix, cred)

    // 判断是否被风控
    if (result.error && /403|302|forbidden|风控/i.test(result.error)) {
      return { valid: false, reason: 'blocked' }
    }

    return { valid: true }
  } catch (err) {
    return { valid: false, reason: err.message }
  }
}
```

### 4.3 防刷机制

小程序端频率限制（基于现有 `consumeQueryToken` 扩展）：

```javascript
const RATE_LIMITS = {
  openid: { maxRequests: 10, windowMs: 60_000 },    // 同一用户 60s 内最多 10 次
  ip: { maxRequests: 30, windowMs: 60_000 },        // 同一 IP 60s 内最多 30 次
  device: { maxRequests: 20, windowMs: 60_000 }     // 异常检测：20 个不同尾号
}

function enforceRateLimit(identifier, type = 'openid') {
  const config = RATE_LIMITS[type]
  const key = `${identifier}:${type}`
  // ... 滑动窗口逻辑
}
```

## 5. API 设计

### 5.1 fetch_proxy 云函数

**请求：**

```json
{
  "stationId": "station_001",
  "phoneSuffix": "1234"
}
```

**响应（成功）：**

```json
{
  "success": true,
  "data": [
    {
      "pickupCode": "12-3-4567",
      "phoneSuffix": "1234",
      "expressCompany": "中通快递",
      "mailNo": "7312345678",
      "mailNoSuffix": "5678",
      "recipientName": "张**",
      "lockerLocation": "A-12",
      "source": "fetch",
      "fetchStationId": "station_001",
      "fetchExpireAt": "2026-08-13T10:00:00Z"
    }
  ]
}
```

**响应（失败）：**

```json
{
  "success": false,
  "message": "当前驿站暂不可用，请稍后重试"
}
```

**验证动作（`action: "verify"`，供 credential_keeper 定时调用）：**

```json
{
  "action": "verify",
  "stationId": "station_001",
  "credentialId": "cred_station_001_0",
  "phoneSuffix": "0000"
}
```

验证成功（凭证有效）：

```json
{
  "success": true,
  "data": { "valid": true, "stationId": "station_001", "credentialId": "cred_station_001_0", "resultCount": 3 },
  "message": "凭证有效"
}
```

验证失败（凭证无效，`success` 仍为 `true`，通过 `data.valid=false` 区分业务失败与服务错误）：

```json
{
  "success": true,
  "data": { "valid": false, "stationId": "station_001", "credentialId": "cred_station_001_0", "reason": "请求被风控拦截，凭证可能失效" },
  "message": "凭证验证失败"
}
```

### 5.2 credential_keeper 云函数

定时触发器配置：

```json
{
  "triggers": [
    {
      "name": "every30Minutes",
      "type": "timer",
      "config": "0 0/30 * * * * *"
    }
  ]
}
```

执行逻辑：

1. 批量获取所有 `status: 'active'` 且 `lastVerifyAt` 超过 30 分钟的凭证。
2. 对每个凭证执行验证请求。
3. 更新凭证状态，失败次数 ≥ 5 发送告警。

### 5.3 pickup 云函数新增 action

**fetchQuery：**

```javascript
case 'fetchQuery': {
  const { phoneSuffix, stationId } = data

  // 1. 参数校验
  if (!/^\d{4}$/.test(phoneSuffix)) {
    return fail('请输入手机号后 4 位')
  }

  // 2. 本地缓存优先
  const cacheKey = `fetch_cache_${phoneSuffix}`
  const cached = await db.collection('pickup')
    .where({ phoneSuffix, source: 'fetch', fetchExpireAt: _.gt(new Date()) })
    .limit(20)
    .get()

  if (cached.data.length > 0) {
    return success({ list: cached.data, source: 'cache' })
  }

  // 3. 委托 fetch_proxy
  const fetchResult = await cloud.callFunction({
    name: 'fetch_proxy',
    data: { phoneSuffix, stationId }
  })

  if (fetchResult.errMsg !== 'cloud.callFunction:ok') {
    return fail('抓取服务暂时不可用')
  }

  return success({
    list: fetchResult.result.data,
    source: 'fetch'
  })
}
```

## 6. 路由策略

### 6.1 驿站选择逻辑

```javascript
class StationRouter {
  async selectStationList(userLocation) {
    // 1. 获取所有活跃驿站
    const stations = await db.collection('stations')
      .where({ status: 'active' })
      .orderBy('priority', 'asc')
      .get()

    // 2. 按健康度过滤
    const healthy = stations.data.filter(s => s.isHealthy !== false)

    // 3. 距离排序（如果有位置信息）
    if (userLocation) {
      healthy.sort((a, b) => {
        const distA = this.calculateDistance(userLocation, a.location)
        const distB = this.calculateDistance(userLocation, b.location)
        return distA - distB
      })
    }

    return healthy
  }

  // 降级策略：主站失败自动切换备用站
  async fallbackQuery(phoneSuffix, primaryResult) {
    if (primaryResult?.data?.length > 0) return primaryResult

    const altStations = await this.selectStationList()
    for (const station of altStations.slice(1)) {
      try {
        const altResult = await this.fetchFromStation(station, phoneSuffix)
        if (altResult?.data?.length > 0) return altResult
      } catch (e) { continue }
    }
    return primaryResult
  }
}
```

### 6.2 凭证轮换策略

```javascript
class CookieManager {
  async acquire(stationId) {
    // 加权轮询：weight 高的优先，lastVerifyAt 早的优先
    const credentials = await db.collection('station_credentials')
      .where({
        stationId,
        isValid: true,
        status: 'active',
        cookieExpireAt: _.gt(new Date()),
        consecutiveFails: _.lt(3)
      })
      .orderBy('weight', 'desc')
      .orderBy('lastVerifyAt', 'asc')
      .limit(1)
      .get()

    if (!credentials.data.length) {
      throw new Error('无可用凭证')
    }

    return credentials.data[0]
  }

  async reportUsage(credId, success, errorMsg) {
    const now = new Date()
    if (success) {
      await db.collection('station_credentials').doc(credId).update({
        data: {
          todayRequests: _.inc(1),
          totalRequests: _.inc(1),
          lastUsedAt: now,
          consecutiveFails: 0
        }
      })
    } else {
      await db.collection('station_credentials').doc(credId).update({
        data: {
          consecutiveFails: _.inc(1),
          lastFailAt: now,
          lastFailReason: errorMsg,
          status: _.cond({
            if: _.gte('consecutiveFails', 5),
            then: 'cooldown',
            else: 'active'
          })
        }
      })
    }
  }
}
```

## 7. 前端交互设计

### 7.1 驿站选择器

```xml
<scroll-view scroll-x class="station-switcher">
  <view
    wx:for="{{stations}}"
    wx:key="stationId"
    class="station-chip {{item.stationId === selectedStationId ? 'active' : ''}} {{item.isAvailable ? '' : 'disabled'}}"
    data-station-id="{{item.stationId}}"
    bindtap="onSelectStation"
  >
    <image wx:if="{{item.logo}}" src="{{item.logo}}" class="station-logo" />
    <text class="station-name">{{item.name}}</text>
    <view wx:if="{{item.isAvailable === false}}" class="station-badge">
      维护中
    </view>
  </view>
</scroll-view>
```

### 7.2 加载状态三阶段

1. **验证本地缓存**（< 500ms）：`正在验证本地缓存... ⚡`
2. **实时抓取**（< 3s）：`正在向驿站实时查询... 🌐`
3. **结果展示**：成功 → 结果卡片 / 失败 → 重试提示

## 8. 防风控策略

### 8.1 请求特征随机化

```javascript
const USER_AGENTS = [
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15',
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36',
  // ... 10+ 种机型
]

function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)]
}

function addRandomDelay() {
  return new Promise(resolve => {
    const delay = 2000 + Math.random() * 3000  // 2-5s 随机延迟
    setTimeout(resolve, delay)
  })
}
```

### 8.2 失败检测与切换

```javascript
function detectBlock(response) {
  const blockPatterns = [
    /403/,
    /302/,
    /forbidden/i,
    /风控/i,
    /验证码/i,
    /登录过期/i
  ]

  const text = typeof response === 'string' ? response : JSON.stringify(response)
  return blockPatterns.some(pattern => pattern.test(text))
}
```

## 9. 测试策略

### 9.1 单元测试

- Cookie 加密/解密正确性
- 凭证选择逻辑（权重、健康度、过期）
- 结果归一化字段映射
- 频率限制滑动窗口算法

### 9.2 集成测试

- 云函数间调用（pickup → fetch_proxy）
- 定时触发器执行（credential_keeper）
- 数据库读写（凭证状态更新、抓取日志写入）

### 9.3 端到端测试

- 小程序端完整查询流程（选择驿站 → 输入尾号 → 查看结果）
- 凭证失效场景（Cookie 过期 → 自动切换备用站）
- 频率限制场景（快速查询 10 次 → 触发限流）

### 9.4 生产验证

- 绑定测试驿站，验证抓取功能
- 模拟 Cookie 失效，验证告警通知
- 压力测试（100 并发查询），验证系统稳定性

## 10. 部署顺序与回滚

### 10.1 部署步骤

1. **创建集合与索引**
   - `stations`（唯一索引：`stationId`）
   - `station_credentials`（唯一索引：`stationId`，普通索引：`isValid`+`status`）
   - `fetch_logs`（普通索引：`stationId`+`createdAt`）

2. **配置环境变量**
   - `COOKIE_ENCRYPTION_KEY`（32 字节，hex 编码）
   - `FETCH_TIMEOUT_MS`（默认 10000）
   - `FETCH_CACHE_DAYS`（默认 7）

3. **部署云函数**
   - 创建 `fetch_proxy` 云函数（Event Function）
   - 创建 `credential_keeper` 云函数（Event Function + Timer Trigger）
   - 更新 `pickup` 云函数（新增 `fetchQuery` action）

4. **更新 cloudbaserc.json**
   - 注册 `fetch_proxy` 和 `credential_keeper`
   - 配置超时时间、内存大小

5. **前端部署**
   - 小程序端新增驿站选择器组件
   - 后台新增「驿站管理」页面

6. **初始化数据**
   - 录入第一个测试驿站
   - 录入测试凭证
   - 执行首次验证

### 10.2 回滚策略

- 如果抓取功能异常，可禁用 `fetchQuery` action，用户仍可使用现有菜鸟 TOP API 通道。
- 如果凭证管理异常，可手动更新 `station_credentials.status = 'disabled'`，停止使用该凭证。
- 如果定时器异常，可删除定时触发器，改为手动验证。

## 11. 监控与告警

### 11.1 核心指标

| 指标 | 阈值 | 告警方式 |
|---|---|---|
| 凭证健康度 | < 50% | 订阅消息 |
| 接口成功率 | < 80% | 订阅消息 |
| 平均响应时间 | > 3s | 订阅消息 |
| 被封次数 | ≥ 3 次/天 | 订阅消息 |
| 用户查询失败率 | > 20% | 订阅消息 |

### 11.2 日志查询

```javascript
// 查询最近 1 小时的抓取失败日志
db.collection('fetch_logs')
  .where({
    action: 'fetch',
    status: 'fail',
    createdAt: _.gt(new Date(Date.now() - 3600000))
  })
  .orderBy('createdAt', 'desc')
  .limit(100)
  .get()
```

## 12. 后续扩展

### P1 阶段（抓取核心）

- 完善 `FetchExecutor` 的 HTML 解析逻辑
- 实现 `ResultParser` 的多格式兼容
- 增加代理 IP 池支持（如需要）

### P2 阶段（前端交互）

- 驿站切换组件动画优化
- 加载状态骨架屏
- 结果卡片交互优化

### P3 阶段（风控体系）

- 异常行为检测（机器学习模型）
- 动态限流策略调整
- 黑名单机制

### P4 阶段（运营完善）

- 后台凭证管理页完整实现
- 监控面板可视化
- 数据导出与报表

---

**文档版本**: v1.0
**创建日期**: 2026-08-06
**维护者**: 开发团队


