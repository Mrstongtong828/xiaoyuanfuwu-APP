# 校园小程序前端

微信原生小程序（WeChat Mini Program），基于微信云开发（CloudBase）运行，与 `pc-admin` 后台共用同一云环境 `cloudbase-d8gtw42z6fee2ec90`。

## 页面结构

| 页面 | 说明 |
| --- | --- |
| `pages/home/home` | 启动页：品牌开场动画（logo/光斑/加载点），约 1.7s 后自动进入取件查询页 |
| `pages/pickup/list/list` | 取件码查询：支持"运单号后4位 / 完整运单号"双模式（主入口为运单号后4位）；已配置模板时展示"开启清理通知"订阅入口 |
| `pages/pickup/result/result` | 查询结果：展示"数据来源：菜鸟官方实时 / 菜鸟数据缓存 / 本地已有数据"、取件码、柜位、存入时间；3 分钟本地有效期自动清除 |
| `pages/pickup/history/history` | 本地查询记录（仅存尾号/运单号、时间、条数，保留 7 天），支持再次查询与删除 |
| `pages/pickup/favorites/favorites` | 我的收藏：待取 / 已取（本人可见，标记已取、恢复待取，保留 30 天） |
| `pages/mine/mine/mine` | 个人中心（查询记录、我的收藏入口） |

> 仅保留取件码查询相关模块（跑腿 / 打印 / 二手 / 日志等业务页已移除）。

## 云函数清单

| 云函数 | 说明 |
| --- | --- |
| `pickup` | 取件码查询：Excel 导入数据管理 + 菜鸟驿站开放平台实时查询（`taobao.cainiao.station.package.query`）、配置管理、手动清理、清理记录、通知测试 |
| `pickupClean` | 定时清理菜鸟过期缓存（每天 03:30，`config.json` 触发器），结果写入 `pickupCleanLogs`，可选订阅消息通知 |
| `login` / `user` / `banner` / `notice` / `errand` / `print` / `secondhand` | 对应业务模块 |

## 取件码查询（菜鸟实时）

- **数据链路**：小程序 → `pickup` 云函数 → TOP 网关（`gw.api.taobao.com`）→ 驿站内部系统；本地缓存优先（5 分钟），过期自动回源，实时失败降级为本地已有数据。
- **查询方式**：运单号后 4 位（主入口，结果展示"货架号 + 运单号后4位 = 取件码"）；完整运单号查询走云函数 `cainiaoQuery`。
- **隐私**：服务端统一脱敏（姓名打码），完整手机号不下发客户端；查询频控 60 秒 30 次防遍历；结果 3 分钟本地自动清除。
- **清理通知（可选）**：`pages/pickup/list/list.js` 顶部 `CLEAN_NOTIFY_TEMPLATE_ID` 填入订阅消息模板 ID 后，查询页出现"开启清理通知"入口；需与云函数环境变量 `CAINIAO_CLEAN_TEMPLATE_ID` 一致（一次性订阅，配额用完后需重新授权）。

> 详细对接与申请说明见 `接口申请说明.md`；云函数配置见 `cloudfunctions/pickup/README.md`。

## 部署

- 在微信开发者工具中导入本目录（`project.config.json` 已配置 AppID 与云环境）。
- 云函数改动：右键 `cloudfunctions/<函数名>` → 上传并部署（云端安装依赖）；`pickupClean` 触发器随部署注册。
- 页面/组件改动：直接上传体验版/正式版即可。
- 依赖：小程序 `package.json` 中的 npm 依赖需在开发者工具"工具 → 构建 npm"后生效（`miniprogram_npm`）。




