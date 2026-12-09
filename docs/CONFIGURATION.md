# 配置

复制根目录 `.env.example` 为 `.env`。标准 Compose 直接使用这些变量。通过 HTTPS 公开服务时，请设置实际的 `PUBLIC_ORIGIN` 和 `COOKIE_SECURE=true`。

## 站点与登录

| 变量 | 默认值与说明 |
| --- | --- |
| `PUBLIC_ORIGIN` | `http://127.0.0.1:8080`（示例）。站点完整来源，无路径或尾部斜杠，用于登录来源校验和通知链接 |
| `APP_TITLE` | `VIP Manager`。用于网页和通知标题 |
| `VITE_APP_TITLE` | 空。可单独覆盖网页和浏览器标题，构建时生效 |
| `TZ` | `Asia/Taipei`。有效 IANA 时区，决定账期、日期和提醒时间。既有 `APP_TIMEZONE` 在 `TZ` 留空时仍可用 |
| `ADMIN_USERNAME` | `admin`。只在首次创建账号时使用 |
| `ADMIN_PASSWORD` | 空时，Compose 为新数据卷生成随机初始密码。读取方式见 [README](../README.md) |
| `COOKIE_SECURE` | 本地示例为 `false`，HTTPS 正式部署使用 `true` |
| `BIND_ADDRESS` / `HTTP_PORT` | `127.0.0.1` / `8080` |
| `TRUST_PROXY` / `TRUSTED_PROXY_RANGES` | Compose 启用代理受信检查，默认范围为 `loopback,linklocal,uniquelocal`。独立后端部署可显式设置 |
| `PUBLIC_DASHBOARD` | `false`。只有明确需要匿名公开订阅数据时才开启 |
| `VITE_API_BASE_URL` | `/api`。前端构建时读取。独立 API 部署需同步配置来源、Cookie 和代理策略 |
| `COMPOSE_PROJECT_NAME` | 新安装为 `vip-manager`。升级时保留旧项目名及其数据卷 |

`APP_TITLE`、`VITE_APP_TITLE` 和 `TZ` 可通过标准 Compose 构建传入前端。修改后执行 `docker compose up -d --build`。

## 通知渠道

Email 和 Bark 默认关闭。每个渠道有单独的启用开关、测试和发送记录。启用的渠道共用每日提醒时间。订阅的提前天数大于一天时，会在到期前一天和到期当天补提醒。发送记录按渠道和账期阶段分别去重。

| 变量 | 默认值与说明 |
| --- | --- |
| `EMAIL_NOTIFICATIONS` | 空时由提醒中心管理。显式设置 `true` 或 `false` 可在服务器锁定状态 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | 默认 `smtp.qq.com` / `465` / `true`。可配置支持 TLS 的 SMTP 服务 |
| `SMTP_USER` / `SMTP_PASSWORD` | SMTP 账号和服务商授权码或专用密码 |
| `EMAIL_FROM` / `EMAIL_TO` | 缺省使用 SMTP 账号。可在高级设置指定发件地址 |
| `EMAIL_REMINDER_HOUR` / `EMAIL_REMINDER_MINUTE` | 默认 `9` / `0`，按 `TZ` 计算。邮件设置中也可编辑 |
| `EMAIL_CONFIG_FILE` | Compose 存放在数据卷，独立后端可通过此路径启用网页配置。非空环境变量优先于已保存设置 |
| `BARK_DEFAULT_SERVER_URL` | `https://api.day.app`。用户可在 Bark 面板保存自己的 HTTPS 服务器 |

Bark 的 Device Key、可选图标 URL 和分组由管理员在网页设置内填写。可使用自托管地址，例如 `https://bark.example.com`。图标默认留空。更换服务器时需重新填写 Device Key。测试按钮将通知提交给当前保存的服务。HTML 与纯文本邮件预览均无需实际发送。

## 备份与升级

保留 `membership_data` 和现有 Compose 项目名。升级前导出应用备份并备份数据卷。在独立备份中保存运行配置与密钥，这类文件不属于源码。升级步骤见[运维指南](OPERATIONS.md)。
