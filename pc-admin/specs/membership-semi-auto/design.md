# 会员与计费系统（半自动）设计

> 状态：已实现（云函数 + 小程序会员中心 + PC 后台会员管理）
> 适用范围：个人开发者/无营业执照场景，采用「人工转账 + 后台审核开通」的半自动方案。

## 1. 业务规则

| 项目 | 规则 |
| --- | --- |
| 免费额度 | 新用户绑定手机号后自动发放 10 次免费查询权益（`users.freeQuotaTotal`） |
| 会员定价 | 9.9 元/年（365 天）、29.9 元/4 年（1460 天，锁定本科生命周期） |
| 开通方式 | 用户转账并备注手机号 → 小程序「提交充值审核」→ 后台核对账单 → 手动通过/拒绝 |
| 会员权益 | 取件码无限次查询；免费额度用尽后未开通会员的用户查询被拦截 |
| 拦截范围 | 绑定用户受免费额度限制；未绑定用户与管理员不受限（保持匿名查询体验） |

## 2. 数据模型

### users（新增字段）
- `isVip: boolean`
- `vipExpireAt: Date|null`
- `freeQuotaTotal: number`（默认 10，可配置）
- `freeQuotaUsed: number`（查询扣减计数）
- `membershipUpdatedAt: Date`

### membership_orders（充值审核单）
| 字段 | 说明 |
| --- | --- |
| `_id` / `orderNo` | 单号 `M+时间戳+随机` |
| `_openid` | 提交用户 |
| `planId` / `planName` / `amount` / `days` | 套餐快照（防后台改价影响历史单） |
| `phone` | 用户填写的转账备注手机号（核对用） |
| `remark` | 用户备注 |
| `status` | `pending` / `approved` / `rejected` |
| `adminNote` | 后台处理说明（拒绝原因用户端可见） |
| `reviewedAt` / `reviewer` / `vipExpireAt` | 审核信息与开通后的到期时间 |

### membership_config（主文档 `_id=main`）
`plans`（套餐数组）、`freeQuotaTotal`、`qrCodeUrl`（https 或 cloud://）、`contactText`、`notice`、`enabled`。

### membership_ops_log（操作审计）
`openid`、`action`、`planId`、`days`、`note`、`operator`、`createdAt`。

## 3. 云函数接口（membership）

| action | 权限 | 说明 |
| --- | --- | --- |
| `getConfig` | 公开 | 套餐/额度/收款码/说明 |
| `getMyStatus` | 登录 | 我的会员状态与免费额度 |
| `submitOrder` | 登录 | 提交充值审核单（防重复：存在 pending 单时拒绝） |
| `myOrders` | 登录 | 我的充值记录 |
| `orderList` | 管理员 | 充值单分页（关键词/状态筛选） |
| `orderApprove` | 管理员 | 通过 → `isVip=true` 并顺延 `vipExpireAt` |
| `orderReject` | 管理员 | 拒绝并记录原因 |
| `userList` | 管理员 | 会员用户分页（会员状态/额度） |
| `userSetVip` | 管理员 | grant / extend / revoke |
| `userResetQuota` | 管理员 | 重置免费额度 |
| `configSave` | 管理员 | 保存计费配置 |

管理员鉴权：`MEMBERSHIP_ADMIN_IDS`（回退 `PICKUP_ADMIN_IDS`/`PICKUP_ADMIN_OPENIDS`）白名单或 `users.role=admin`。

### 免费额度扣减（pickup 云函数）
- `queryByPhoneSuffix` / `queryByMailNoSuffix` / `cainiaoQuery` 在查询入口调用 `assertQueryAllowed`。
- 绑定非会员用户：`freeQuotaUsed+1`（`_.inc` 原子扣减），剩余为 0 时返回 `QUOTA_EXCEEDED`（code 4031）。
- 成功响应附带 `membership` 汇总，供小程序提示剩余次数。

## 4. 端侧改动

### 小程序
- 新页面 `pages/membership/membership`（会员中心）：状态卡片、免费额度进度、套餐选择、收款码、提交充值审核表单、我的充值记录。
- 「我的」页新增「会员中心」入口（`onMembership`）。

### PC 后台
- 新页面 `src/views/membership.vue`，路由 `/membership`（组：商业化）。
- 三个页签：充值审核（通过/拒绝）、会员用户（开通/延长/取消/重置额度）、计费配置（套餐/额度/收款码/说明）。
- 双数据源：`src/api/membership.js` + `src/mock/membership.js`。

## 5. 部署清单

1. 云开发控制台创建集合：`membership_orders`、`membership_config`、`membership_ops_log`。
2. 部署云函数 `membership`；更新部署 `pickup`、`login`。
3. 后台「计费配置」填写收款码与说明。
4. 小程序上传「会员中心」页面。

## 6. 后续（全自动）演进
接入微信支付后，在支付回调中调用与 `orderApprove` 相同的开通逻辑即可；`membership_orders` 结构可复用（新增 `payChannel`/`transactionId`）。
