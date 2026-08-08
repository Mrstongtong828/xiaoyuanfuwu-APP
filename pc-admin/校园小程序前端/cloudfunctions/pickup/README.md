# pickup 云函数（取件码查询）

## 数据来源（双通道）

1. **Excel 导入（原方案）**：驿站掌柜系统导出 Excel，后台批量导入到 `pickup` 集合，`source` 为空（页面显示“导入”）。
2. **菜鸟驿站开放平台（新方案）**：调用 `taobao.cainiao.station.package.query`，按手机号后 4 位或运单号实时查询取件码，结果回写 `pickup` 集合（`source: 'cainiao'`，批次 `CAINIAO`），本地缓存优先，缓存过期后自动回源。

Excel 导入会识别并保存 `物流公司`、`包裹状态`、`入库时间`、`是否预售下沉`。其中 `isPresaleDownstream` 使用三态布尔值：`true`（是）、`false`（否）、`null`（未提供或无法识别）。

## 菜鸟对接前置条件

- 以**企业 ISV** 身份入驻菜鸟开放平台（open.cainiao.com），完成资质认证并申请/绑定 `taobao.cainiao.station.package.query`。
- 驿站老板用**驿站主账号**（菜鸟/淘宝账号，不支持子账号）授权你的应用，获得授权 Token（有效期约 1 年，到期需重新授权）。
- 接口业务参数与返回结构以你申请通过后看到的官方文档为准；字段命名不匹配时在 `cainiao.js` 顶部集中调整。

## 配置方式（二选一，环境变量优先）

### 方式 A：环境变量（推荐生产使用）

在云开发控制台为 `pickup` 云函数配置环境变量：

| 变量名 | 说明 |
| --- | --- |
| `CAINIAO_APP_KEY` | 菜鸟开放平台应用 AppKey |
| `CAINIAO_APP_SECRET` | 应用 AppSecret（严禁下发到客户端） |
| `CAINIAO_SESSION` | 驿站主账号授权后生成的 Token |
| `CAINIAO_STATION_ID` | 驿站 ID（数字） |
| `CAINIAO_ENABLED` | 是否启用，默认 `true` |
| `CAINIAO_CACHE_TTL_MS` | 本地缓存有效期，默认 300000（5 分钟） |
| `CAINIAO_CLEAN_TEMPLATE_ID` | 订阅消息模板 ID（可选，用于清理结果通知） |
| `CAINIAO_CLEAN_NOTIFY_OPENIDS` | 接收清理通知的小程序 openid，逗号分隔（可选） |

### 方式 B：云数据库配置（后台页面填写）

后台“取件码查询 → 菜鸟对接”页签保存配置，写入 `cainiao_config` 集合 `main` 文档（仅管理员可通过云函数读写）。

## 云函数 action 一览

| action | 权限 | 说明 |
| --- | --- | --- |
| `queryByPhoneSuffix` | 用户 | 按手机尾号查取件码（本地优先，菜鸟实时兜底） |
| `cainiaoQuery` | 用户（限流） | 按手机尾号或运单号实时查询 |
| `cainiaoConfig` | 管理员 | 读取菜鸟配置（脱敏） |
| `cainiaoSaveConfig` | 管理员 | 保存菜鸟配置 |
| `cainiaoTest` | 管理员 | 测试菜鸟连接（区分鉴权/参数/网络错误） |
| `cainiaoCleanCache` | 管理员 | 手动清理过期菜鸟缓存 |
| `cainiaoCleanLogs` | 管理员 | 查看清理记录（pickupCleanLogs 集合） |
| `cainiaoNotifyTest` | 管理员 | 测试订阅消息通知 |
| `list / batchImport / batchList / clearBatch / remove / pickup` | 管理员 | 原有取件记录管理 |

## 部署

微信开发者工具中右键 `cloudfunctions/pickup` → “上传并部署：云端安装依赖”即可（依赖仅有 `wx-server-sdk`，`cainiao.js` 使用 Node 内置 `https`/`crypto`）。
## 定时清理任务（pickupClean 云函数）

项目已包含 `cloudfunctions/pickupClean` 云函数，通过 `config.json` 注册定时触发器：

- 默认每天 03:30 执行（cron：`0 30 3 * * * *`，可在 `config.json` 的 `triggers[0].config` 修改）。
- 清理规则：
  1. `pickup` 集合中 `source='cainiao'` 且缓存已过期（`cainiaoCacheExpireAt < now`）的待取件记录；
  2. `source='cainiao'` 且缺失过期时间的待取件记录（兜底）；
  3. `source='cainiao'` 且超过保留天数（默认 7 天）的历史记录。
- 环境变量：`CAINIAO_RETENTION_DAYS`（保留天数，默认 7）、`CAINIAO_MAX_REMOVE`（单次最大删除数，默认 2000）。
- 监控：
  - 每次执行结果写入 `pickupCleanLogs` 集合（后台“菜鸟对接”页签的“清理记录”可查看最近 10 条）。
  - 可选订阅消息通知：配置 `CAINIAO_CLEAN_TEMPLATE_ID` + `CAINIAO_CLEAN_NOTIFY_OPENIDS` 后，每次执行向指定 openid 发送结果通知。
  - 订阅消息为“一次性订阅”，接收人需提前在小程序内授权（配额用完后需重新授权）；模板 data 字段（thing1/number2/time3）需与公众平台模板一致，可在 pickupClean/index.js 的 sendNotify 中调整。
  - 小程序端授权入口：`pages/pickup/list/list.js` 顶部 `CLEAN_NOTIFY_TEMPLATE_ID` 填入同一个模板 ID 后，取件码查询页会出现“开启清理通知”入口（`wx.requestSubscribeMessage`）；请保证两端模板 ID 一致。
- 部署：微信开发者工具右键 `cloudfunctions/pickupClean` → “上传并部署：云端安装依赖”；触发器会随部署注册，也可在云开发控制台 → 云函数 → pickupClean → 触发器 中确认/新增。
- 手动触发：调用 pickupClean 并传 `{ action: 'clean' }`；或后台“菜鸟对接”页签点【清理过期缓存】（走 pickup 的 `cainiaoCleanCache` 动作）。



