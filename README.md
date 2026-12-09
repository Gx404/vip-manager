# VIP Manager

自托管的会员和订阅看板。可管理到期日期、自动续期与付款记录，按币种查看费用，导出日历，备份和恢复数据。桌面与手机均支持浅色、深色主题。

提醒中心提供 **Email (SMTP)** 和 **Bark**。两个渠道可独立启用与测试，任一渠道单独使用或同时开启。邮件支持 HTML 与纯文本预览。提前超过一天的订阅会在到期前一天和当天补提醒，每个渠道按账期和阶段去重。

## 快速开始

需要 Docker Engine 和 Docker Compose v2。

```sh
git clone https://github.com/Gx404/vip-manager.git
cd vip-manager
cp .env.example .env
docker compose up -d --build
```

在 Windows PowerShell 中，用 `Copy-Item .env.example .env` 复制配置。打开 `http://127.0.0.1:8080`，以 `admin` 登录。空数据库首次启动时，Compose 会在数据卷内生成随机密码。请在私人终端读取并妥善保存：

```sh
docker compose exec -T backend cat /app/backend/data/bootstrap-password
```

也可在首次启动前自行设置 `ADMIN_PASSWORD`。若采用自行设置的密码，服务会直接使用该配置。公开部署时，将 `PUBLIC_ORIGIN` 改为实际 HTTPS 地址，启用 `COOKIE_SECURE=true`，并通过反向代理提供 HTTPS。

## 常用配置

| 变量 | 用途 |
| --- | --- |
| `PUBLIC_ORIGIN` | 用户实际访问的站点地址，包含协议且不带路径 |
| `APP_TITLE` / `VITE_APP_TITLE` | 站点、浏览器和提醒标题。默认 `VIP Manager`。`VITE_APP_TITLE` 仅覆盖前端标题 |
| `TZ` | 账期和提醒时区。默认 `Asia/Taipei` |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASSWORD` | SMTP 设置。也可在提醒中心的 Email 面板配置 |
| `BARK_DEFAULT_SERVER_URL` | Bark 默认服务器，初始为 `https://api.day.app`。面板支持自托管 HTTPS 地址、Device Key、可选图标和分组 |

修改前端构建配置后，重新运行 `docker compose up -d --build`。完整参数见[配置说明](docs/CONFIGURATION.md)。

## 备份与升级

从看板导出订阅备份，另行备份 Docker 数据卷、私有配置和凭据。升级时保留现有 Compose 项目名和 `membership_data` 数据卷。旧安装的项目名可以先从运行容器的 Compose 标签查出，再写入本地 `.env` 的 `COMPOSE_PROJECT_NAME`。升级后检查健康接口、登录和提醒设置。详见[运维指南](docs/OPERATIONS.md)和[部署说明](docs/DEPLOYMENT.md)。

开发环境使用 Node.js 24，执行 `npm ci`、`npm run check`。本地开发步骤和浏览器回归检查见[开发指南](docs/DEVELOPMENT.md)。图标来源见[第三方声明](THIRD_PARTY_NOTICES.md)。
