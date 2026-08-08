# 核心查询与数据过滤（双重匹配）设计

> 状态：已实现（pickup 双重匹配门控 + sms 短信验证云函数 + 登录绑定改造 + 小程序/后台适配）

## 1. 背景与目标

查询方式保持「手机后四位」。但后端抓取到包裹后**不能全量下发**，必须与用户身份比对：
防止他人用相同尾号乱查他人取件码。

## 2. 身份绑定（替代方案）

暂缓收集学生证（含身份证号/学号等敏感数据，个人开发者风险高），改为：

```
微信授权登录唯一ID (OpenID) + 手机号验证码 + 宿舍号（标准地址）
```

- OpenID：小程序登录云函数自动获取（`cloud.getWXContext().OPENID`）。
- 手机号验证码：云函数 `sms`（腾讯云短信），验证码 SHA-256 哈希存储、5 分钟过期、
  60s 重发限制、每小时 5 条上限；`login` 云函数在服务端二次调用 `sms.verifyCode`，
  防止客户端伪造 `phoneVerified`。
- 宿舍号：`users.standardAddress`，即“标准地址”，用于与包裹收货地址比对。

## 3. 双重匹配门控（pickup 云函数）

`applyIdentityFilter(rows, callerId)`：
1. 管理员（白名单 / `users.role=admin`）→ 放行全部（`matchMode=admin`）。
2. 未绑定身份（无已验证手机号且无标准地址）→ 不下发任何取件码，
   返回 `needBinding=true`，小程序引导去绑定。
3. 普通用户 → 逐件匹配：
   - 手机号强匹配：`pkg.phone == user.phone` 且 `user.phoneVerified === true`（reason=phone）
   - 地址匹配兜底：规范化后 `pkg.recipientAddress` 包含 `user.standardAddress`（reason=address）
   - 匹配失败的不下发取件码。

响应附带 `matchMode` / `matchedCount` / `needBinding`，小程序端据此提示。

### 地址规范化（addressMatch.js）

- 去空白/标点、全角转半角、转小写
- 楼栋写法统一：`3号楼/3幢/3楼 → 3栋`
- 房间尾缀归一：`502室/502房/502号 → 502`
- 匹配规则：短串（≥4 字符）包含于长串

## 4. 改动清单

| 端 | 文件 | 说明 |
| --- | --- | --- |
| 云函数 | `pickup/addressMatch.js` | 地址规范化 + 包裹-用户匹配纯逻辑（可单测） |
| 云函数 | `pickup/cainiao.js` | 提取并持久化 `recipientAddress` |
| 云函数 | `pickup/index.js` | 3 个查询动作接入 `applyIdentityFilter` |
| 云函数 | `sms/*`（新增） | 短信验证码 sendCode/verifyCode |
| 云函数 | `login/index.js` | 服务端校验验证码 + 保存 standardAddress/phoneVerified |
| 云函数 | `user/index.js` | updateProfile 支持 standardAddress |
| 小程序 | `pages/login/*` | 宿舍号 + 验证码输入/获取 |
| 小程序 | `pages/pickup/list/list.js` | needBinding 引导绑定、匹配提示 |
| 小程序 | `pages/pickup/result/*` | “已通过手机号/宿舍号匹配”标识 |
| 后台 | `membership` 云函数 + `membership.vue` | 会员用户列表展示标准地址/手机验证状态 |

## 5. 上线注意

- 新集合：`sms_codes`。
- `sms` 云函数环境变量（生产必配，否则为开发模式直接回显验证码）：
  `SMS_SECRET_ID / SMS_SECRET_KEY / SMS_SDK_APP_ID / SMS_SIGN_NAME / SMS_TEMPLATE_ID`。
- 行为变化：未绑定身份的匿名查询不再下发取件码（引导绑定），符合“防乱查”目标。
