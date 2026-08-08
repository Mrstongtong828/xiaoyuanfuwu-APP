# 菜鸟包裹同步助手

该助手运行在指定的 Windows 同步电脑上，可管理多个菜鸟驿站账号。首次为每个账号建立登录会话并绑定同步设备后，Windows 计划任务会按时顺序导出、解析并通过签名接口直接写入 CloudBase，不需要保持后台页面打开。

## 在其他电脑上安装

1. 在后台“同步菜鸟包裹信息”弹窗中下载同步助手安装包。
2. 解压 `cainiao-sync-agent.zip`，双击 `install-agent.cmd`。
3. 看到 `Installation completed` 后返回后台，点击“重新检测”，状态应为“已运行”。

安装器会：

- 检查 Node.js LTS 和 Google Chrome，缺失时尝试通过 Windows Package Manager 安装。
- 将助手安装到 `%LOCALAPPDATA%\CampusCainiaoSync`。
- 立即启动本地服务，并注册当前 Windows 用户登录后自动启动。
- 优先使用 Windows 计划任务；如系统限制创建计划任务，自动回退到当前用户启动项。
- 保留已有 `settings.json`、账号浏览器会话和最近运行状态。
- 将安装目录权限限制为当前 Windows 用户和 SYSTEM。

> 首次使用时，需要在后台新增账号并逐个点击“建立登录”。菜鸟会话过期后只需重新登录对应账号；同步助手不会保存账号密码，也不会绕过短信、滑块或扫码验证。

## 更新与卸载

- 更新：下载最新安装包，再次运行 `install-agent.cmd`，会覆盖程序文件并保留菜鸟登录会话。
- 卸载：运行安装目录或安装包中的 `uninstall-agent.cmd`，会停止助手、移除自启项和本地登录会话。

## 本地开发与诊断

```bash
npm ci
node sync.mjs server       # 启动服务，默认 127.0.0.1:8787
node sync.mjs login <accountId>  # 为指定账号建立菜鸟登录会话
node sync.mjs run <accountId>    # 手动同步指定账号
node sync.mjs scheduled          # 无头执行全部启用账号并直接导入云端
node sync.mjs export-only  # 只导出 Excel
node sync.mjs explore      # 保存查件页快照用于调试
```

健康检查：`GET http://127.0.0.1:8787/api/health`。

实时查件：`POST http://127.0.0.1:8787/api/accounts/<accountId>/query`，JSON 请求体为 `{ "phoneSuffix": "手机号后四位" }`。助手复用该账号的 Chrome 登录会话，在菜鸟查件页查询并逐条点击“查看”，只返回本次匹配的姓名、手机号和运单号。若 `downloads` 中存在该账号最近导出的 Excel，还会以完整运单号为键合并取件码、货架号、物流公司、包裹状态和入库时间；重复运单号不会自动合并。

每次同步导出后会自动执行增量补全：继承上一次补全文件中已确认的联系人，只对姓名或手机号仍为空的运单逐条查询。默认每批最多 100 条、每条间隔 1500ms；完成后在 `downloads` 生成 `cainiao-enriched-<accountId>-<dateRange>.xlsx`，并将同一批记录写入云数据库。已有运单只填补空的姓名/手机号，不覆盖已有联系人。登录或人机验证中断时保留已完成结果，下次同步继续。

补全文件可通过 `GET /api/downloads/<fileName>` 下载。该路由仅允许下载助手生成的补全 Excel，并沿用本地服务的 Origin 白名单。

登录过期时接口返回 `401` 和 `code: "needs_login"`；菜鸟要求人机验证时返回 `409` 和 `code: "needs_verification"`。助手不会在日志中打印联系人、Cookie、令牌或敏感接口原始响应。

`settings.json` 保存设备绑定、每日计划和账号别名；`profiles/<accountId>` 保存各账号独立的 Chrome 会话。设备密钥不会出现在本地 API、日志或安装包中。

## 配置

`config.json` 中的常用字段：

| 字段 | 说明 |
| --- | --- |
| `days` | 命令行运行时默认导出最近 N 天 |
| `loginWaitSeconds` | 等待手动登录的最长时间 |
| `serverPort` | 本地服务端口，默认 `8787` |
| `enrichmentEnabled` | 是否在导出后自动补全姓名和手机号 |
| `enrichmentBatchSize` | 每次同步最多补全的缺失联系人记录数，默认 `100` |
| `enrichmentDelayMs` | 每条敏感信息查询之间的间隔，默认 `1500ms` |
| `allowedOrigins` | 允许调用本地助手的后台站点来源 |

本地服务只监听 `127.0.0.1`，且会校验浏览器 `Origin`，不向局域网暴露。
