# 多账号无人值守同步技术设计

## 1. 架构结论

采用“本地编排 + 公网签名导入 + 后台管理”的三层结构：

1. 本地同步助手管理账号、独立 Chrome 会话、计划任务和执行队列。
2. 新建 `pickupSyncIngest` CloudBase HTTP Function，接收设备签名的批量导入与状态上报。
3. 现有 `pickup` Event Function 增加管理员设备注册、撤销和查询动作；后台页面通过现有登录态调用。

不让本地助手保存管理员登录态，也不让公共 HTTP 接口依赖匿名 CloudBase 用户。HTTP Function 的平台访问规则允许公网调用，但所有业务请求必须通过设备签名校验。

```mermaid
sequenceDiagram
    participant Admin as 后台管理员
    participant UI as PC 后台
    participant Agent as 本地同步助手
    participant Cainiao as 菜鸟工作台
    participant Manage as pickup Event Function
    participant Ingest as pickupSyncIngest HTTP Function
    participant DB as CloudBase 数据库

    Admin->>UI: 注册并绑定同步设备
    UI->>Manage: 管理员登录态创建设备
    Manage-->>UI: deviceId + 一次性设备密钥
    UI->>Agent: 写入设备配置
    Admin->>Agent: 逐个建立账号会话
    Agent->>Cainiao: 保存独立 Chrome 会话
    Note over Agent: Windows 每日计划任务触发
    loop 每个启用账号
        Agent->>Cainiao: 复用会话并导出 Excel
        Cainiao-->>Agent: Excel
        Agent->>Agent: 解析、分批、签名
        Agent->>Ingest: HMAC 签名请求
        Ingest->>DB: 去重写入 + 运行状态
        Ingest-->>Agent: 新增/重复数量
    end
    UI->>Manage: 查询设备与运行摘要
    Manage->>DB: 读取同步状态
```

## 2. 模块边界

### 2.1 本地同步助手

在 `scripts/cainiao-sync` 中扩展：

- `sync.mjs`：账号队列、登录模式、定时模式、本地管理 API、云端签名提交。
- `agent-config.mjs`：配置读取、校验、原子写入和敏感字段脱敏。
- `request-signing.mjs`：请求体哈希、规范字符串和 HMAC-SHA256。
- `configure-schedule.ps1`：创建、更新或禁用每日 Windows 计划任务。
- 安装器：升级时保留 `settings.json`、`profiles/` 和运行历史；限制配置目录 ACL 为当前 Windows 用户。

运行模式：

- `node sync.mjs server`：本地管理服务，随 Windows 登录启动。
- `node sync.mjs scheduled`：执行所有启用账号，完成后退出，供每日计划任务调用。
- `node sync.mjs login <accountId>`：可见 Chrome 窗口，只建立指定账号会话。
- `node sync.mjs run [accountId]`：手动执行全部或单个账号。

计划执行默认使用无头 Chrome。若检测到登录页，立即把该账号标记为 `needs_login`，不等待验证码，并继续下一个账号。只有显式登录动作才打开可见 Chrome。

### 2.2 本地配置

安装目录下新增 `settings.json`，不进入安装包：

```json
{
  "schemaVersion": 1,
  "device": {
    "deviceId": "psd_xxx",
    "deviceSecret": "一次性设备密钥",
    "ingestUrl": "https://.../api/pickup-sync"
  },
  "schedule": {
    "enabled": true,
    "time": "02:00",
    "days": 7,
    "retryCount": 3
  },
  "accounts": [
    {
      "id": "acct_xxx",
      "name": "一号驿站",
      "enabled": true
    }
  ]
}
```

每个账号使用 `profiles/<accountId>/`。账号 ID 由助手生成，不直接使用账号名作为目录名，避免路径注入和重命名丢失会话。

### 2.3 本地管理 API

本地服务仍只监听 `127.0.0.1`，并继续校验允许来源：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api/health` | 版本、协议和绑定状态 |
| `GET` | `/api/settings` | 脱敏设置、账号状态、计划摘要 |
| `PUT` | `/api/settings/schedule` | 更新每日时间和日期范围 |
| `POST` | `/api/device/bind` | 保存后台签发的设备信息 |
| `POST` | `/api/accounts` | 新增账号别名 |
| `PATCH` | `/api/accounts/:id` | 重命名或启停账号 |
| `DELETE` | `/api/accounts/:id` | 删除账号配置；会话目录需明确确认 |
| `POST` | `/api/accounts/:id/login` | 打开可见 Chrome 建立会话 |
| `POST` | `/api/accounts/:id/sync` | 手动同步单个账号 |
| `POST` | `/api/sync` | 手动同步全部启用账号 |
| `GET` | `/api/jobs/status` | 当前作业和账号级进度 |

所有写接口限制 JSON 请求体大小，并拒绝未知字段。运行中不允许修改账号或计划配置。

## 3. 云端安全设计

### 3.1 设备密钥

两个云函数共同配置 `PICKUP_SYNC_MASTER_KEY`，该值只存在于 CloudBase 函数环境变量中。

设备注册流程：

1. `pickup` Event Function 验证当前管理员。
2. 生成随机 `deviceId`。
3. 使用 `HMAC-SHA256(masterKey, "device:v1:" + deviceId)` 派生 `deviceSecret`。
4. 数据库只保存 `SHA256(deviceSecret)`、设备元数据和启用状态。
5. 明文 `deviceSecret` 仅在注册响应中返回一次；后台立即发送给本机助手，不写入浏览器持久存储。

导入函数根据环境主密钥和 `deviceId` 重建相同的设备密钥，再验证请求签名。仅获得数据库内容无法推导设备密钥。

### 3.2 请求签名

本地助手发送以下请求头：

- `X-Sync-Device`：设备 ID
- `X-Sync-Timestamp`：Unix 毫秒时间戳
- `X-Sync-Request-Id`：随机 128 位请求 ID
- `X-Sync-Signature`：Base64URL HMAC-SHA256

规范签名串：

```text
POST\n/api/pickup-sync\n<deviceId>\n<timestamp>\n<requestId>\n<SHA256(rawBody)>
```

服务端规则：

- 时间偏差超过 5 分钟则拒绝。
- 使用恒定时间比较签名。
- 请求体最大 1 MB，单批最多 500 条记录。
- `pickup_sync_requests` 使用 `SHA256(deviceId + ':' + requestId)` 作为文档 ID；已存在则视为重放并拒绝。
- 只有签名验证完成后才写入重放记录和业务数据。
- 设备已撤销、签名错误、请求过期均返回 `401/403`，不泄露具体密钥信息。

### 3.3 CloudBase 函数类型

- `pickup`：保留 Event Function，Nodejs18.15，通过 Web SDK 调用，负责管理员设备管理。
- `pickupSyncIngest`：新建 HTTP Function，Nodejs18.15，原生 `http` 模块监听 `9000`，包含 LF 格式可执行 `scf_bootstrap`。
- 为 HTTP Function 创建网关路径 `/api/pickup-sync`。
- 平台函数规则允许公网调用；业务层签名是唯一授权入口。
- CORS 不作为设备鉴权。接口只接受 `POST`，健康检查使用 `GET /health`。

## 4. 数据模型

### 4.1 `pickup_sync_devices`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | `deviceId` |
| `name` | string | 管理员设置的设备名 |
| `secretHash` | string | 设备密钥 SHA-256，仅用于审计/轮换校验 |
| `keyVersion` | number | 主密钥派生版本，初始为 1 |
| `status` | string | `active` / `revoked` |
| `createdBy` | string | 管理员 UID |
| `createdAt` | date | 创建时间 |
| `revokedAt` | date/null | 撤销时间 |
| `lastSeenAt` | date/null | 最近有效请求时间 |
| `lastRun` | object/null | 最近一轮汇总 |

### 4.2 `pickup_sync_requests`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 设备 ID 与请求 ID 的摘要 |
| `deviceId` | string | 来源设备 |
| `requestId` | string | 幂等请求 ID |
| `batchId` | string | 业务同步批次 |
| `createdAt` | date | 接收时间 |
| `expiresAt` | date | 清理时间，建议保留 7 天 |

### 4.3 现有 `pickup` 记录扩展

无人值守导入新增：

- `source: "cainiao_unattended"`
- `sourceAccountId`
- `sourceAccountName`
- `syncDeviceId`
- `syncRunId`
- `batchId`
- `importedBy: "device:<deviceId>"`

现有运单号全局去重规则保持不变。

## 5. 导入与失败处理

1. 每个账号导出后立即解析并按最多 500 条分批提交。
2. 每个请求使用稳定的 `requestId`；网络超时重试时复用同一 ID，服务端返回此前结果或明确标记重复。
3. 临时网络错误采用 2 秒、5 秒、15 秒退避，默认最多 3 次。
4. 登录失效属于账号级不可重试错误；该账号标记 `needs_login`。
5. 云端签名或设备撤销错误属于设备级错误；立即终止整轮同步。
6. 单账号导出/解析错误只影响该账号，队列继续。
7. 作业摘要持久化到本地 `run-state.json`，并在每个有效云端请求后更新设备最近运行状态。

## 6. Windows 计划任务

新增任务 `Campus Cainiao Daily Sync`：

- 执行动作：安装时检测到的 Node 绝对路径 + `sync.mjs scheduled`。
- 触发器：管理员配置的每日时间。
- `StartWhenAvailable = true`，错过计划后补跑。
- `MultipleInstances = IgnoreNew`，避免重叠运行。
- 以当前 Windows 用户、非管理员权限运行。
- 禁用自动同步时禁用或移除该任务，但保留登录启动的本地服务任务。

## 7. 后台界面设计规范

### Purpose Statement

界面服务于需要重复检查同步状态的后台管理员，核心任务是快速判断设备是否在线、哪些账号可自动运行、下一次执行时间和最近失败点。信息密度应适合日常运维，不增加解释型或营销型内容。

### Aesthetic Direction

Industrial/utilitarian。沿用现有后台的低干扰运营工具风格，以表格、状态标签和明确命令为主。

### Color Palette

- 主操作与品牌强调：`#C96545`
- 成功状态：`#4F7A45`
- 警告状态：`#B7791F`
- 错误状态：`#C94B45`
- 中性界面：`#303133`、`#F4F5F3`、`#D9DDE3`

这是对现有项目 Element Plus 与品牌色的窄范围继承，不引入新的主色体系。

### Typography

- 中文正文与控件：`Microsoft YaHei`
- 版本号、设备 ID 和时间：`Consolas`

### Layout Strategy

保留现有“同步包裹信息”弹窗入口。桌面端采用非对称双栏：左侧约三分之二为账号列表与逐账号操作，右侧约三分之一为设备绑定、自动计划和最近运行摘要；移动端转为单列。账号使用紧凑列表行而非嵌套卡片，固定操作区宽度避免状态变化导致布局跳动。

### 交互状态

- 顶部固定展示本地助手、云端设备绑定两个状态。
- 账号行展示：名称、启用开关、会话状态、最近成功时间、登录/同步/更多操作。
- 计划区使用开关、时间选择器和天数步进器。
- “同步全部”是主命令；运行期间展示账号级队列进度并锁定结构性配置。
- 设备密钥只在绑定流程内短暂传递，不在界面显示或复制。
- 图标统一使用现有 `@element-plus/icons-vue`，不新增手绘图标或表情符号。

## 8. API 设计

### 8.1 `pickup` Event Function 新动作

- `syncDeviceCreate`：管理员创建并返回一次性密钥。
- `syncDeviceList`：管理员读取设备和最近运行状态。
- `syncDeviceRevoke`：管理员撤销设备。

### 8.2 `pickupSyncIngest` HTTP Function

`POST /api/pickup-sync`

```json
{
  "runId": "run_xxx",
  "batchId": "SYNC_acct_xxx_20260806_xxx",
  "account": { "id": "acct_xxx", "name": "一号驿站" },
  "records": []
}
```

响应：

```json
{
  "success": true,
  "data": {
    "insertedCount": 120,
    "skippedCount": 15,
    "batchId": "SYNC_acct_xxx_20260806_xxx"
  }
}
```

`POST /api/pickup-sync/status` 用于账号级或整轮结果上报，使用相同签名协议。

## 9. 测试策略

- 纯函数单元测试：配置校验、账号 ID、签名规范化、时间窗、重放 ID、记录标准化。
- 本地服务测试：账号 CRUD、运行互斥、单账号失败后队列继续、敏感字段不出现在 GET 响应。
- 云函数测试：无签名、错签名、过期、撤销、重放、超限、幂等重试和运单去重。
- 安装测试：升级保留会话和设置；两个计划任务均使用 Node 绝对路径。
- 浏览器验证：桌面和移动弹窗、四账号长名称、运行中状态、会话过期状态。
- 生产验证：绑定测试设备，关闭后台网页执行一次计划任务，确认数据库记录和运行摘要。

## 10. 部署顺序与回滚

1. 创建集合与必要索引。
2. 配置两个函数的 `PICKUP_SYNC_MASTER_KEY`。
3. 更新 `pickup` Event Function。
4. 创建 `pickupSyncIngest` HTTP Function、权限和网关路由。
5. 部署兼容旧协议的前端和同步助手。
6. 绑定设备并建立账号会话，最后启用每日计划。

旧的网页手动同步流程在本期保留，作为迁移期回退路径。若无人值守导入异常，可撤销设备并禁用每日任务，不影响现有取件查询和手动导入。
