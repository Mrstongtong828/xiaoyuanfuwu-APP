# 多驿站抓取架构 · 任务清单

## P0 阶段：基础搭建（已完成 ✅）

### 1. 技术文档 ✅
- [x] 创建 `specs/campus-pickup-fetch/design.md` 技术设计文档
- [x] 包含完整的架构设计、数据模型、API设计、部署策略

### 2. 云函数骨架 ✅
- [x] 创建 `fetch_proxy` 云函数骨架
  - [x] `index.js`：CookieManager、FetchExecutor、ResultParser 类框架
  - [x] `package.json`：依赖配置
  - [x] `response.js`：统一响应格式
  - [x] 详细的 TODO 标记，标注需要实现的功能点

- [x] 创建 `credential_keeper` 云函数骨架
  - [x] `index.js`：凭证验证、告警通知逻辑框架
  - [x] `package.json`：依赖配置
  - [x] `response.js`：统一响应格式
  - [x] 详细的 TODO 标记，标注需要实现的功能点

### 3. pickup 云函数扩展 ✅
- [x] 新增 `setupFetchCollections` action：初始化集合
- [x] 新增 `fetchQuery` action：委托给 fetch_proxy 的查询入口
- [x] 实现本地缓存优先策略

### 4. 配置更新 ✅
- [x] 更新 `cloudbaserc.json` 注册新云函数
  - [x] `fetch_proxy`：超时 20s，内存 256MB
  - [x] `credential_keeper`：超时 30s，定时触发器（每 30 分钟）

---

## P1 阶段：抓取核心（已完成 ✅，2026-08-06）

### 1. fetch_proxy 核心实现 ✅
- [x] 实现 `encryptCookie` / `decryptCookie`（AES-256-GCM，密文格式 `iv:authTag:data`）
- [x] 实现 `httpPostForm`（参考 cainiao.js，支持自定义 headers/超时/状态码返回）
- [x] 实现 `getRandomUserAgent`（12 种机型/浏览器）
- [x] 实现 `CookieManager.acquire`（有效/未过期/未冷却，权重优先 + 最近验证优先）
- [x] 实现 `CookieManager.reportUsage`（成功清零连续失败；失败达 3 次进入冷却）
- [x] 实现 `FetchExecutor.fetchPackage`（携带 Cookie 模拟 POST，风控/登录失效检测）
- [x] 实现 `FetchExecutor.parseResponse`（JSON / HTML data-* / 内嵌 JSON 多格式兼容）
- [x] 实现 `normalizePackage`（字段归一化，与 cainiao 记录对齐，来源标记 `fetch`）
- [x] 实现 `writeFetchLog`（抓取/验证审计日志）
- [x] 新增 `action='verify'`：供 credential_keeper 验证指定凭证（不写 pickup、不上报使用量）
- [x] 新增联调模式：`FETCH_MOCK=1` 或驿站 `fetchMock=true` 返回模拟数据
- [x] 核心逻辑拆分为 `core.js`（纯逻辑，可单测）+ `index.js`（入口）

### 2. credential_keeper 核心实现 ✅
- [x] 实现 `verifyCredential`（委托 fetch_proxy `verify` action，避免重复实现）
- [x] 实现 `notifyAdmin`（订阅消息告警，兼容 cainiao_config.notifyOpenids）
- [x] 实现驿站整体健康状态更新逻辑（`aggregateStationHealth` 纯函数可单测）
- [x] 新增 `config.json`（openapi: subscribeMessage.send 权限）
- [x] 单次最多验证 100 条凭证，超时调整为 120s

### 3. 环境变量配置（部分完成）
- [x] `cloudbaserc.json` 已配置 `TEST_PHONE_SUFFIX`（fetch_proxy / credential_keeper）
- [x] `cloudbaserc.json` 已配置 `FETCH_TIMEOUT_MS` / `FETCH_CACHE_DAYS`（fetch_proxy）
- [ ] 在 CloudBase 控制台为 **fetch_proxy** 配置 `COOKIE_ENCRYPTION_KEY`（32 字节 hex）【部署必配】
- [ ] 在 CloudBase 控制台为 credential_keeper 配置 `ALERT_TEMPLATE_ID`（订阅消息模板 ID，可选）
- [ ] 在 CloudBase 控制台为 credential_keeper 配置 `ALERT_OPENIDS`（告警接收者 openid，可选）

### 4. 第三方接口适配（待真机确认）
- [ ] 确认第三方驿站抓取接口的实际 URL / 请求参数名 / 响应结构
- [ ] 需要时在 `stations` 集合文档配置 `fetchUrl` / `fetchExtraParams` / `fetchParamMap`
- [ ] 真实接口字段与 `core.js` 中 `normalizePackage` 的候选 key 不一致时，在 `core.js` 顶部集中调整

---

## P2 阶段：前端交互（待实施）

### 1. 小程序端
- [ ] 创建驿站选择器组件（横向滑动胶囊）
- [ ] 实现分阶段 Loading（验证缓存 → 实时抓取）
- [ ] 优化结果卡片交互

### 2. 后台管理端
- [ ] 创建「驿站管理」页面
- [ ] 实现凭证录入界面（加密存储）
- [ ] 实现凭证状态监控面板

---

## P3 阶段：风控体系（待实施）

### 1. 频率限制
- [ ] 扩展 `consumeQueryToken` 支持 IP/设备限流
- [ ] 实现异常行为检测（20 个不同尾号）

### 2. 防风控策略
- [ ] 实现请求特征随机化（User-Agent、延迟）
- [ ] 实现失败检测与自动切换逻辑
- [ ] 实现代理 IP 池支持（如需要）

---

## P4 阶段：运营完善（待实施）

### 1. 监控与告警
- [ ] 实现监控面板可视化
- [ ] 实现核心指标告警（健康度、成功率、响应时间）

### 2. 数据导出
- [ ] 实现抓取日志导出功能
- [ ] 实现凭证使用统计报表

---

## 部署清单

### 1. 集合与索引
```bash
# 在小程序端调用云函数初始化集合
wx.cloud.callFunction({
  name: 'pickup',
  data: { action: 'setupFetchCollections' }
})

# 在 CloudBase 控制台手动创建索引：
# - stations: 唯一索引 stationId
# - station_credentials: 唯一索引 stationId，普通索引 isValid+status
# - fetch_logs: 普通索引 stationId+createdAt
```

### 2. 环境变量
在 CloudBase 云函数配置中添加：
```
# fetch_proxy（必配）
COOKIE_ENCRYPTION_KEY=<32字节hex密钥>
FETCH_TIMEOUT_MS=10000
FETCH_CACHE_DAYS=7
TEST_PHONE_SUFFIX=0000
# fetch_proxy（可选）：第三方抓取接口全局默认地址（优先级低于 stations.fetchUrl）
FETCH_STATION_URL=<第三方驿站抓取接口地址>

# credential_keeper（可选）
TEST_PHONE_SUFFIX=0000
ALERT_TEMPLATE_ID=<订阅消息模板ID>
ALERT_OPENIDS=<管理员openid,逗号分隔>
```
注意：`COOKIE_ENCRYPTION_KEY` 只需配置在 fetch_proxy（凭证验证已委托 fetch_proxy verify action）。

### 3. 云函数部署
```bash
# 部署顺序
1. 部署 pickup 云函数（已有扩展）
2. 部署 fetch_proxy 云函数（新建）
3. 部署 credential_keeper 云函数（新建）
4. 启用定时触发器
```

### 4. 初始化数据
- [ ] 录入第一个测试驿站
- [ ] 录入测试凭证
- [ ] 执行首次验证

---

## 验证清单

### 1. 单元测试
- [x] Cookie 加密/解密正确性（test/fetchProxyCore.test.mjs）
- [x] 凭证选择逻辑（权重、健康度、过期）与使用上报/冷却（test/fetchProxyCore.test.mjs）
- [x] 结果归一化字段映射（test/fetchProxyCore.test.mjs）
- [x] 响应解析（JSON / HTML / 内嵌 JSON / 业务错误）
- [x] 驿站健康状态聚合（test/credentialKeeperCore.test.mjs）
- [ ] 频率限制滑动窗口算法

### 2. 集成测试
- [ ] 云函数间调用（pickup → fetch_proxy）
- [ ] 定时触发器执行（credential_keeper）
- [ ] 数据库读写（凭证状态更新、抓取日志写入）

### 3. 端到端测试
- [ ] 小程序端完整查询流程（选择驿站 → 输入尾号 → 查看结果）
- [ ] 凭证失效场景（Cookie 过期 → 自动切换备用站）
- [ ] 频率限制场景（快速查询 10 次 → 触发限流）

---

## 回滚策略

如果抓取功能异常：
1. 禁用 `fetchQuery` action，用户仍可使用现有菜鸟 TOP API 通道
2. 手动更新 `station_credentials.status = 'disabled'`
3. 删除定时触发器，改为手动验证

---

**文档版本**: v1.0
**创建日期**: 2026-08-06
**最后更新**: 2026-08-06（P1 阶段完成）

