# 后端 API

所有数据接口均在 `/api` 下，使用 JSON。前端默认走同源反向代理；独立分域部署时前端设置 `VITE_API_BASE_URL`，后端 `PUBLIC_ORIGIN` 设为前端来源。

浏览器使用后端设置的 HttpOnly Cookie，前端必须 `credentials: "include"`。所有 POST 都需要 `Content-Type: application/json`，浏览器会话另需 `X-Requested-With: membership-dashboard`。请求携带 Origin 时必须匹配配置来源。

外部客户端使用 `Authorization: Bearer <令牌>`。显式 Authorization 独立校验，忽略 Cookie，认证失败返回 401，权限不足返回 403。令牌不能调用登录或退出接口。详见 [MCP 接入说明](../mcp/README.md)。

- `read`（默认）可 GET 看板、订阅及历史、付款及对账、待核对账期和汇率。
- `read_write` 另可 POST 订阅的 create、update、delete、renew、undoRenew，删除失效历史，补录、确认、更正或删除付款。
- `full` 可调用除登录、退出以外的全部 API，包括会话查询、订阅全部操作、通知管理与测试、备份导出与恢复、创建及吊销令牌。仍受所属用户和原接口权限约束，例如通知设置仅供主管理员使用。可签发新的全部权限令牌，吊销一枚不会连带吊销它已创建的其他令牌。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | /api/health | 健康状态，不返回配置或私人数据 |
| GET | /api/dashboard | 匿名响应不含别名。首页快照：items、canManage、publicDashboard、today、timeZone、spending；公开模式支持匿名只读，包含获准公开的本月／年度支出聚合 |
| POST | /api/auth/login | JSON：username、password |
| GET | /api/auth/session | 当前用户 |
| POST | /api/auth/logout | JSON：{}，销毁会话 |
| GET | /api/tokens | 登录浏览器或 full，返回有效令牌 items，含 id、name、tokenPrefix、scopes、createdAt、lastUsedAt，时间为毫秒 |
| POST | /api/tokens | 登录浏览器或 full，提交 name 和可选 scopes（默认 read，可选 read_write、full），201 返回 item 和仅此一次的 token |
| POST | /api/tokens/revoke | 登录浏览器或 full，提交 { id }，立即吊销当前用户的指定令牌 |
| GET | /api/notifications/status | 主管理员查看启用状态、脱敏邮箱、时区/时间、测试冷却和最近 5 条结果；不返回授权码 |
| GET | /api/notifications/settings | 仅主管理员读取可编辑邮件设置、授权码是否已设置、revision 和环境变量锁定字段；不返回授权码 |
| POST | /api/notifications/settings | `{ revision, settings }`；原子保存邮件配置并即时应用，不发邮件；版本冲突或环境覆盖返回 409 |
| POST | /api/notifications/test | 空 JSON `{}`；SMTP 测试。每分钟一次（429 + Retry-After） |
| GET | /api/notifications/preview | 主管理员读取邮件标题、HTML、纯文本与示例标记 |
| GET | /api/notifications/bark | 主管理员读取 Bark 设置、配置标记、冷却时间和最近发送记录 |
| POST | /api/notifications/bark | 保存 `enabled`、`serverUrl`、`iconUrl`、`group`，可选 `deviceKey`。更换服务器时须重新填写已有 Key |
| POST | /api/notifications/bark/test | 空 JSON `{}`；向已保存的服务器发送测试通知。冷却与 Email 分开 |
| GET | /api/subscriptions | 返回 items、initialized |
| POST | /api/subscriptions | 以下 action 操作。item.alias 为可选私有别名，空白合并后最多 24 个字符。更新省略时保留，空串清除。提醒和管理员备份包含别名 |
| GET | /api/payments | 当前用户有效的续费与付款记录，返回 logs，以及报表/有效期计算用 billingFacts；已撤销和作废记录不再返回 |
| GET | /api/payments/reconciliation | 当前会员已知但尚未确认付款的账期，返回 periods；只读，不生成付款或费用 |
| GET | /api/payments/pending-periods | 查询 id 指定的自动续期记录，返回逐期待核对的 periods；已付款或明确排除的区间不再列出 |
| POST | /api/payments/backfill | { subscriptionId, entries }；逐笔登记明确核对后的真实付款；每项含 amount、currency、paidOn、startDate、endDate、note，重叠付款跳过 |
| POST | /api/payments/confirm | { id, entry }；为已有单期自动顺延记录保存实付金额、币种、付款日期和固定有效期 |
| POST | /api/payments/update | { id, entry, expected }；修改一笔已支付记录；entry / expected 为 amount、currency、paidOn、note，保留修改前信息，冲突返回 409 |
| POST | /api/payments/void | { id }；兼容旧路径，现直接删除这笔付款并从支出中排除，订阅有效期不变 |
| GET | /api/subscriptions/history | 私人流水；可选 subscriptionId、offset（默认 0）、limit（默认 50，最大 100）；返回 logs、total |
| POST | /api/subscriptions/history/delete | JSON：{ id }；兼容清理当前用户已撤销或作废的旧记录；有效记录仍受保护，不存在或不属于当前用户返回 404 |
| GET | /api/exchange-rate | 需登录；currency 与 date 查询购买日到人民币历史汇率，不写入订阅 |
| GET | /api/backup | 当前用户全量业务 JSON，带下载响应头，不含密码或会话 |
| POST | /api/backup/preview | { backup }，完整校验并返回计数及 revision，不写入数据 |
| POST | /api/backup/import | { backup, mode, expectedRevision, confirmReplace? }，事务导入 |

`/api/dashboard` 登录后返回完整当前用户记录；未登录且 `PUBLIC_DASHBOARD=true` 时仅返回单管理员的展示字段和获准公开的支出聚合，`note` 固定为空字符串、`version` 为 0、`canManage=false`，不返回其他用户记录、付款明细或账期事实。`today` 是应用时区的 YYYY-MM-DD，`timeZone` 与续期、付款日期校验一致。`spending` 为 monthTotal、yearTotal、monthCount、yearCount、monthMissingRates、yearMissingRates；只根据明确有效的已付款记录和真实付款日期汇总，缺汇率的付款保留数量、不计入人民币合计。未开启公开展示时返回 401。所有响应不缓存。订阅读写需要对应权限，`/api/auth/session` 接受浏览器登录态或 full 令牌；公开看板不授予写入权限。

订阅操作：

- initialize：将当前用户清单设为已初始化，不删除任何记录。
- create：item 为完整会员记录，可选 payment（amount、currency、paidOn、note）明确登记首笔实付，服务有效期固定为 item 的账期，与会员同一事务写入。省略 payment 只创建会员，不推算付款。id 可留空由服务端生成 UUID；页面为一个新表单固定 UUID，完全相同的请求重试不新增第二条，已有 ID 内容不一致返回 409。
- update：id、version、完整 item。item.id 必须匹配 id。
- renew：id、version、可选 requestId（UUID，用于重试幂等）、payment（amount、currency、paidOn、note）、renewalMode（continue / restart）。continue 从原到期日接续一期，补录不会跳到今天；restart 仅用于已到期订阅，从实际付款日重开一期，付款日不得早于原到期日。付款日期不得晚于应用时区今天；返回 item、renewal、undoUntil；新日期由后端计算，不信任浏览器传来的续费日期。省略 payment 的兼容请求使用旧价格和今天作为付款日期；省略 renewalMode 保留旧行为：未过期接续，过期从服务端今天重开。
- undoRenew：id、version、logId。仅在手动续费后 30 秒且当前版本仍等于该流水结果版本时允许；恢复 item 并删除该次续费记录。兼容响应中的 renewal 只在本次结果中提供，不再持久化为已撤销记录。
- delete：id、version、可选 deleteMode。默认 keep-payments，删除会员及未付款续期，保留有效已付款历史；purge 同事务清理该会员的付款、账期事实和关联提醒，不影响其他会员或其他用户。

会员记录字段：id、name、alias（可选）、plan、category、amount、currency、purchaseDate、fxRateToCny、fxRateDate、fxRateSource、cycle、customDays、startDate、endDate、reminderDays、autoRenew、note、color、version。

**v5 及以后的 amount 是原币金额，不再是旧 v4 的人民币折算值**，最多两位小数，范围 0–10,000,000。currency 使用 [币种清单](../shared/currency.ts) 中的 30 个代码；fxRateToCny 为每单位原币对应的人民币数（大于 0、不超过 100,000）。外币必须提供完整的购买日期、报价日期、汇率与来源；fxRateDate 不得晚于 purchaseDate。fxRateSource 为 manual 或 frankfurter。省略币种的旧记录按 CNY 处理，人民币汇率只能为 1。日期为 YYYY-MM-DD，1900–2200 年，endDate 必须大于 startDate。006 迁移增加邮件提醒发送去重与失败重试记录，不改变会员账期数据。

兼容旧 v4 请求/备份的 billingAmount、billingCurrency、exchangeRate、exchangeRateDate：以 billingAmount 恢复原币数值，不再次换算旧 amount。混用两套币种字段会拒绝。数据库 original_amount_cents 保存原币整数分，amount_cents 保留旧人民币折算整数分；业务读取使用原币与快照。旧版客户端应随服务端一同更新，不应将新版 amount 当作人民币。

购买日期/汇率与本期账期分离。手动 renew 将本次实付金额、币种和付款日期保存为最新续费默认值，外币汇率异步补齐；undoRenew 恢复原来的价格、币种、日期和汇率。流水的旧价格快照用于保留前一期信息，payment 保存本次实际付款，二者不能混用。自动顺延只维护日期并按新账期开始日刷新预算汇率，不伪造已付款。

修改已支付记录时，只有币种或付款日期变化才重新查询汇率；更正记录保存在 payment.corrections。有效期固定。若修改的是最新一笔续费，且卡片价格未单独修改，则同步最新默认价格；修改更早的记录不覆盖后来的价格。旧版日期更正与历史导入接口保留兼容；待核对和多期自动续期通过逐笔 backfill 记录真实付款，查询候选账期本身不会写入数据。

金额报表只读取 paymentState 为 paid、未撤销、未作废且付款日期不晚于应用时区今天的付款。cash / accrual 保留兼容名称，均按真实付款日归入月份和年度，不再按服务期摊销或用会员价格、审计旧价格、billingFacts 推算费用；monthly / forecast 为 0、upcoming 为空。删除付款后不会从估算补回原金额。

category：影音娱乐、购物电商、AI 工具、云存储、办公效率、设计与创作、云服务与网络、游戏会员、学习教育、生活服务、其他服务。cycle：monthly、quarterly、yearly、custom。

API 和 JSON 导入仍接受旧别名：购物会员 → 购物电商、云盘存储 → 云存储、效率办公 → 办公效率、网络服务 → 云服务与网络；保存和响应使用新名称，其他未知分类拒绝。007 迁移一次性重命名现有分类，并将原在影音娱乐/其他服务下、名称以醒图或 Xingtu 开头的记录移入设计与创作；原在生活服务/其他服务下、名称以盒马、Hema 或 Freshippo 开头的记录移入购物电商。仅更新受影响记录的 category、version、updated_at，保留金额、日期、汇率和流水；旧表单版本冲突返回 409。后续启动不会重新分类用户改过的记录。

startDate/endDate 是本期账期边界，不是最早开通时间。autoRenew=true 时，独立后台任务在 APP_TIMEZONE 的 endDate 当天进入下一账期，启动时和每分钟检查一次；停机后直接补齐到包含当天的一期。不依赖 GET 请求，不会实际扣款或确认支付。自动更新原子地递增 version 并写入内部续期审计表；旧表单保存可能返回 409。改 startDate/endDate/cycle/customDays 会重设续费日锚点；只改备注或开关不会丢失原续费日。登录后的订阅返回 renewalAnchorDate 供前端正确预览月末和闰日接续；服务端始终重新计算结果。公开 API 不返回续费锚点或审计记录。

成功返回 item 或 id；错误返回 error、code。状态码：400 输入错误、401 未登录/凭据错误、403 来源或防跨站校验失败、404 记录不存在、409 版本冲突、413 请求过大、429 登录尝试或并行汇率查询过多、500 服务异常、502 历史汇率服务不可用。

登录限制：SHA-256(IP + ':' + username) 复合桶，每 15 分钟最多 10 次失败/进行中的校验；回环地址窗口降为 30 秒并告警，成功登录清除对应桶。429 携带真实剩余 Retry-After；最多同时执行 2 次密码校验，最多保留 10,000 个活动桶，防止换用户名无限消耗内存/数据库。IP 必须来自受控反代链，不能直接采用客户端伪造的头。正确代理配置仍是必要条件，不能宣称单靠用户名分桶就解决所有 DoS。

## 历史汇率查询

例如 `GET /api/exchange-rate?currency=USD&date=2024-05-03` 返回 currency、requestedDate、rateDate、rate、source。只查询传入的历史日期；遇休市可能返回此前最近报价（最多相差 14 天），拒绝未来报价、无效数值或币对不匹配。未来请求日期返回 400。CNY 返回固定 1，不访问外部服务。

外币请求只向 Frankfurter 发送币种与日期，不发送会员名称、金额、备注或账号。超时为 8 秒，同一键合并并发请求，最多 4 个不同查询在途、256 个缓存条目、缓存 24 小时。失败返回 502 / FX_UNAVAILABLE，不改用实时汇率，不缓存失败；忙碌返回 429 / FX_BUSY 和 Retry-After。获取成功也不写入数据，需显式保存订阅。参考报价不是银行卡实际结算金额。

## JSON 格式与并发恢复

格式：application 为 vip-manager、formatVersion 导出为 4（导入接受 1–4）、顶层 currency 为 CNY（报表本位币），另有 exportedAt、subscriptions、renewalLogs、billingFacts。每项保存自身原币金额及完整汇率快照；订阅增加 renewalAnchorDate；流水和账期事实字段见 [shared/renewals.ts](../shared/renewals.ts)。billingFacts 只保存有效旧账期、覆盖关系和费用排除区间，不保存已删除付款的金额、付款日期、备注或修改历史。历史未知金额为 null，不能伪造为 0；默认删除保留有效付款，purge 则清理该会员全部历史。旧人民币备份自动补齐 CNY/1，旧 v4 币种字段按上述规则升级。私人接口始终鉴权，公开看板不返回流水/锚点。

preview 返回 revision、subscriptions、logs、existing、newSubscriptions、skippedSubscriptions、newLogs 和 paymentConflicts（merge / replace 各自冲突数）。import 必须提交原 revision 作为 expectedRevision，预览后任何业务变化会返回 409。mode=merge 只插入新 ID；mode=replace 还必须 confirmReplace=true，替换当前用户业务数据，不改变账号。实际导入重新校验付款区间冲突，冲突返回 409 / IMPORT_PAYMENT_CONFLICT；未来付款日期在预览与导入均拒绝。成功返回 importedSubscriptions、importedLogs、skippedSubscriptions。导入后的版本递增，旧表单失效，导入流水不可快捷撤销。

所有文件在写入前完成日期、金额、ID 唯一性、账期锚点、格式版本校验，写入过程事务化。普通请求体 20 KB；仅已鉴权的两个导入端点允许 20 MB，最多 2,000 条订阅和 10,000 条流水。

## 邮件配置

`settings` 为 `{ enabled, host, port, username, from, to, reminderHour, reminderMinute, password? }`。保存需要 GET 返回的 `revision`；`password` 省略或留空时保留已有授权码，更换 host、port 或 username 时必须提供新授权码。收件地址和发件地址留空时使用 username。始终启用服务器证书验证的 SSL/TLS，不接受关闭加密参数。

GET/POST 返回可见设置、`passwordConfigured`、`timeZone`、`revision`、`editable`、`lockedFields`，不会返回授权码。仅主管理员可用，沿用登录、来源和 CSRF 校验；并发保存冲突拒绝覆盖。文件写入失败时保留旧文件和运行中设置。保存不触发测试发送，不重置发送去重、失败历史或测试冷却；测试邮件仍需显式调用 `/notifications/test`。
