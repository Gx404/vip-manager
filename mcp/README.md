# VIP Manager stdio MCP

使用 Node.js 24，从仓库根目录启动，保留同级 `shared/` 目录。无额外 npm 依赖，无监听端口。

1. 登录看板，进入「设置 → API 令牌」，为当前客户端创建令牌。只查询时保留默认只读。完整值只在创建时显示一次。
2. 通过客户端的私密环境变量功能向子进程注入 `VIP_API_URL` 和 `VIP_API_TOKEN`。前者填站点 HTTPS 源地址，可带 `/api`，例如 `https://example.org/api`。仅本机回环支持 HTTP。后者填完整令牌，不加 Bearer。不要把值写入命令行、仓库、聊天或日志。
3. 将 stdio 命令设为 `node`，参数为 `mcp/server.mjs` 的绝对路径。若当前目录是仓库根目录，等价命令为 `node mcp/server.mjs`。在客户端完成初始化后用 `tools/list` 读取参数约束。

| 工具 | 用法 |
| --- | --- |
| vip_dashboard | 空对象，返回时区、今天、订阅数量和支出 |
| vip_list_subscriptions | 可选 query、offset、limit。更新、续费及删除前查 id 和 version |
| vip_list_payments | 可选 subscriptionId、offset、limit，返回有效付款 |
| vip_create_subscription | name、amount、startDate、endDate。可指定稳定的 id，传 payment 才登记首笔付款 |
| vip_update_subscription | id、version、changes，仅填写改动字段 |
| vip_renew_subscription | id、version，默认从到期日接续并按原价记今天的实付。可传 payment、renewalMode、稳定的 requestId |
| vip_add_payment | subscriptionId、amount、currency、paidOn、startDate、endDate，可选 note。重叠账期返回 skipped |
| vip_delete_subscription | id、version，保留有效付款历史 |

以上前三个查询工具只需 read，后五个工具需 read_write 或 full。日期格式为 YYYY-MM-DD，payment 包含 amount、currency、paidOn 和可选 note。金额使用原币单位。结果可能含私有别名、备注和付款信息，仅接入获授权的客户端。

## 管理工具

以下七个工具均需 full。令牌权限受所属用户限制。full 可通过 HTTP API 管理其他令牌及通知，不能登录或退出。客户端应在用户明确同意相应变更后才传确认参数，确认值必须为布尔值。

| 工具 | 参数与限制 |
| --- | --- |
| vip_get_notification_settings | channel 为 email 或 bark。返回开关、配置状态和提醒时间，邮件另返回 revision、可编辑状态及锁定字段 |
| vip_update_notification_settings | channel、changes 和 confirm=true。email 需传上次查询的 expectedRevision，可改 enabled、reminderHour、reminderMinute。bark 可改 enabled、group |
| vip_export_backup | 空对象，返回 backup 业务 JSON，包含私人备注、别名和账本。仅在可信客户端处理，不写本地文件 |
| vip_preview_backup | 传 backup，返回当前 revision、导入数量及冲突预览，不修改数据 |
| vip_import_backup | 传同一份 backup、预览的 revision 作为 expectedRevision 和 mode。merge 跳过已有 ID。replace 覆盖当前用户业务数据，须另传 confirmReplace=true |
| vip_list_tokens | 空对象，返回管理 ID、名称、权限及时间，不返回令牌、前缀或哈希 |
| vip_revoke_token | 传列表中的 id 及 confirm=true。吊销当前令牌后后续调用会返回 401 |

例如先以 `{"channel":"email"}` 查询，再将返回的 revision 填入 `{"channel":"email","expectedRevision":"<上次查询的版本>","changes":{"reminderHour":9},"confirm":true}`。通知工具只操作已有设置，不接收或回传授权码、设备密钥和收件地址，不发送测试通知。启用渠道会影响服务端之后的定时提醒。

导入前请导出并妥善保存当前备份，再预览待导入数据。覆盖前核对数量和冲突，确认后传 `mode="replace"` 和 `confirmReplace=true`。版本冲突需重新预览，切勿直接重复提交。仅支持业务 JSON，不包含认证信息和通知配置。客户端需能处理完整备份消息，大备份建议在浏览器中操作。MCP 不提供令牌创建、任意 URL 请求或文件写入。

每次调用只访问配置的同源 API，不跟随重定向。出错不自动重试，超时或断线先查询确认结果，勿换新 ID 重复提交。401 请核对令牌或重新签发，403 请检查权限，409 请刷新记录。退出登录不会吊销令牌。
