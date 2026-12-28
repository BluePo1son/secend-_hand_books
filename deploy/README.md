# 测试环境部署（无域名 · IP + 端口，复用宝塔 PostgreSQL）

适用于**没有域名、只通过 `http://<服务器IP>:<端口>` 访问**，且已通过宝塔等面板装好 PostgreSQL 的 Linux 测试服务器。采用 Docker Compose 单入口方案，只构建 `api` 与 `web` 两个容器，**不启动 MySQL、Redis、PostgreSQL 容器**：

```text
浏览器 / 微信开发者工具
        │  http://<服务器IP>:6163
        ▼
┌────────────────────────────────────────┐
│ web（Nginx，桥接网络，宿主机 6163→80）    │
│  /admin/  → 运营后台静态页面                  │
│  /api/    → 反代 http://api:3000              │
│  /health  → 反代 http://api:3000              │
│  /uploads/→ 反代 http://api:3000              │
└──────────────┬─────────────────────────┘
               │ Compose 内网 api:3000
               ▼
   api（NestJS，桥接网络，不映射宿主机端口）
               │ 只读挂载 /tmp/.s.PGSQL.5432
               ▼
  宝塔 PostgreSQL（宿主机，127.0.0.1:5432 + 本地 Unix socket）
```

- 只对外发布一个端口（默认 `6163`）：运营后台 `http://<IP>:6163/admin/`，学生端全功能 H5 演示版 `http://<IP>:6163/demo/`，小程序接口 `http://<IP>:6163/api/v1`，图片 `http://<IP>:6163/uploads/...`。`api` 不映射宿主机端口，只在 Compose 内网可达；`web` 走 Docker 发布端口，外部访问不依赖宿主机防火墙额外放行 API 端口。
- 复用的是宿主机宝塔已运行的 PostgreSQL，不创建 `db` 容器。API 通过只读挂载宿主机 PostgreSQL 的 Unix socket（`/tmp/.s.PGSQL.5432` → 容器内 `/tmp/.s.PGSQL.5432`）连接，不要求数据库监听 Docker 网关；也不要把 5432 暴露到公网。
- MySQL、Redis 由宝塔继续提供，本部署不启动、不重启它们，也未在 Compose 中声明这些服务；当前书巷后端使用 PostgreSQL，不依赖 MySQL/Redis 容器。
- 本项目在共享服务器上统一使用 `lylx` 前缀：Compose 项目 `lylx-shuxiang-test`，容器 `lylx-shuxiang-test-api-1` / `lylx-shuxiang-test-web-1`，镜像 `lylx-shuxiang-test-api:latest` / `lylx-shuxiang-test-web:latest`，PostgreSQL 库 `lylx_book_dev`、账号 `lylx_book_app`。
- 上传图片持久化在 Docker 卷 `lylx-shuxiang-test_book_test_uploads`，重启不丢；数据库数据由宝塔 PostgreSQL 持久化，容器重启不影响。

> 该栈用于**测试环境**：`NODE_ENV=development`、fake 微信登录、fake 内容安全、邀请码校内认证、演示 seed。无域名 HTTP 下不能启用 `NODE_ENV=production`（会拒绝 fake 登录驱动，且管理后台 Cookie 带 `Secure` 无法在 HTTP 下发送）。生产部署待 M5（真实微信能力 + HTTPS 域名）。

## 一、服务器前置条件

1. Linux 服务器（x86_64 / arm64），已安装 Docker Engine 24+ 与 Docker Compose v2（`docker compose version` 可执行），并已配置可用的镜像加速。
2. 宝塔已安装并启动 PostgreSQL（已在 PostgreSQL 18.7 上验证）；宿主机 `127.0.0.1:5432` 可连，本地 socket 存在且容器可读（通常 `srwxrwxrwx /tmp/.s.PGSQL.5432`）。已为书巷创建带 `lylx` 前缀的独立数据库和账号（推荐库名 `lylx_book_dev`、账号 `lylx_book_app`）。不要为部署把 PostgreSQL 暴露到公网。
3. 云安全组与系统防火墙放行对外端口（默认 `6163/tcp`）：
   - 云服务器：控制台安全组入方向放行 `6163`
   - 本机防火墙（如启用）：
     ```bash
     # ufw
     sudo ufw allow 6163/tcp
     # 或 firewalld
     sudo firewall-cmd --permanent --add-port=6163/tcp && sudo firewall-cmd --reload
     ```
4. 将仓库代码放到服务器，例如：
   ```bash
   git clone <仓库地址> book
   cd book
   ```
   （或把整个 `book/` 目录上传到服务器，保证 `backend/`、`frontend/`、`deploy/` 同级。）

## 二、首次部署

在仓库根目录执行：

```bash
# 1. 生成部署环境文件并修改配置（真实 .env 已被 gitignore，不会提交）
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
vi deploy/.env
```

`deploy/.env` 至少修改：

| 变量 | 说明 |
|---|---|
| `WEB_PORT` | 对外统一端口，默认 `6163`；被占用时改成其他端口（如 `16163`） |
| `DATABASE_URL` | 宝塔 PostgreSQL 的 Unix socket 连接串，例如 `postgresql://lylx_book_app:<密码>@localhost/lylx_book_dev?host=/tmp&schema=public`；密码只用字母数字，避免 URL 转义问题；`host=/tmp` 对应容器内挂载的 socket 目录 |
| `ROSTER_HASH_SECRET` | 学号名册 HMAC 密钥，至少 16 位，建议 32 位以上随机字符串 |
| `SEED_ADMIN_PASSWORD` / `SEED_OPERATOR_PASSWORD` | 首次 seed 的 `admin` / `operator` 密码，**必须分别改成唯一强密码**；`replace-with-*` 占位值和旧版公开默认口令会被启动脚本拒绝，禁止直接使用仓库样例部署 |
| `SEED_STUDENT_PASSWORD` | 演示学生账号密码（默认 `Shuxiang2026`） |
| `RUN_SEED` | 默认 `false`，避免容器/宿主机重启反复重置演示数据；仅全新测试库首次初始化且需要 Demo 数据时临时设为 `true`，成功后改回 `false` 并重建 `api` |

宝塔 PostgreSQL 建库示例（用有权限的 PostgreSQL 管理员执行一次，请替换密码）：

```sql
CREATE ROLE lylx_book_app LOGIN PASSWORD '<强密码>';
CREATE DATABASE lylx_book_dev OWNER lylx_book_app ENCODING 'UTF8' TEMPLATE template0;
```

然后启动：

```bash
# 2. 构建镜像并启动（首次会构建后端与后台镜像，耗时数分钟）
docker compose -f deploy/docker-compose.test.yml up -d --build

# 3. 查看容器状态与日志；正常应只有 api、web 两个服务
docker compose -f deploy/docker-compose.test.yml ps
docker compose -f deploy/docker-compose.test.yml logs -f api
```

启动命令不会创建 `db` 容器。API 启动时自动执行：检查管理密码不是占位值/旧公开默认值 → `prisma migrate deploy` → 若 `RUN_SEED=true` 才写入演示 seed → 启动 API；`web` 等 API 健康后再启动。`.env.example` 的 `RUN_SEED` 安全默认是 **`false`**，重复重启不会重置演示账号、书目或既有预约。`SEED_ADMIN_PASSWORD`/`SEED_OPERATOR_PASSWORD` 若仍是 `replace-with-*` 占位值或旧版公开默认口令，启动脚本会在迁移前直接失败退出，无论 `RUN_SEED` 是 true 还是 false。**全新测试库首次需要演示数据时**：先把 `deploy/.env` 的两个管理密码改成各自唯一的强密码，把 `RUN_SEED` 临时改为 `true`，再执行 `docker compose -f deploy/docker-compose.test.yml up -d --build`；首次 seed 成功后立即把 `RUN_SEED` 改回 `false` 并执行 `docker compose -f deploy/docker-compose.test.yml up -d api` 重建 API。若旧部署此前用公开默认密码创建过 admin/operator，需用新的强密码并临时 `RUN_SEED=true` 重建一次 API 以重写哈希，再切回 `false`。

## 三、验证

```bash
# 健康检查：应返回 {"data":{"status":"ok","service":"shuxiang-api","database":"up"}}
curl http://<服务器IP>:6163/health/ready

# 运营后台：浏览器打开
#   http://<服务器IP>:6163/admin/
#   （访问 http://<服务器IP>:6163/ 会自动跳转到 /admin/）
```

小程序端：

1. 编辑 `frontend/miniprogram/miniprogram/config.ts`，把 `SERVER_BASE_URL` 改为服务器地址：
   ```ts
   const SERVER_BASE_URL = 'http://<服务器IP>:6163';
   ```
   （`API_BASE_URL` 与 `ASSET_BASE_URL` 会随之生效，端口与 `deploy/.env` 的 `WEB_PORT` 保持一致。）
2. 用微信开发者工具打开 `frontend/miniprogram`，在「详情 → 本地设置」勾选 **不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书**。
3. 演示账号见 [backend/README.md](../backend/README.md) 的「开发演示账号」；后台用 `admin` / `deploy/.env` 中的 `SEED_ADMIN_PASSWORD` 登录。

> 重要限制：微信小程序**真机预览 / 体验版**要求 HTTPS + 已备案域名，纯 `http://IP:端口` 无法在真机请求。本方案仅适用于**微信开发者工具**内测试（已勾选不校验合法域名）。如需真机测试，需要另行准备 HTTPS 域名或内网穿透隧道。

## 四、日常运维

```bash
# 更新代码后重新构建并滚动启动（上传卷保留；宝塔数据库不受影响）
git pull
docker compose -f deploy/docker-compose.test.yml up -d --build

# 查看日志 / 状态（应只有 api、web）
docker compose -f deploy/docker-compose.test.yml logs -f api
docker compose -f deploy/docker-compose.test.yml ps

# 停止书巷应用容器（保留上传图片；不会停止或删除宝塔任何数据库）
docker compose -f deploy/docker-compose.test.yml down

# 危险：同时删除上传图片卷（不可恢复，确认后再执行；不会删除宝塔 PostgreSQL 中的数据）
# docker compose -f deploy/docker-compose.test.yml down -v
```

- **`RUN_SEED` 与自动 seed**：安全默认是 `false`；API 因部署更新、断电或 `restart` 重新启动时只迁移并启动，不会重跑 seed，也不会把已有演示书目状态重置为初始值。仅首次初始化空测试库（或明确需要重置演示数据）时，临时把 `deploy/.env` 的 `RUN_SEED` 设为 `true` 并重建 API；完成后立即改回 `false` 再 `up -d api`。不要用 `restart api` 应用 `.env` 修改：`restart` 不重建容器，仍使用旧环境变量。容器/宿主机重启后如需确认当前变量，可查看 `docker compose -f deploy/docker-compose.test.yml exec api printenv RUN_SEED`。
- **PostgreSQL 重启或升级后**：如果宝塔重启 PostgreSQL 导致宿主机 socket 文件被重建，单文件 bind mount 可能仍指向旧 socket；API 健康检查会失败，此时执行 `docker compose -f deploy/docker-compose.test.yml up -d --force-recreate api` 重新挂载即可。`database` 不健康时业务请求不会成功，请先恢复宝塔 PostgreSQL。
- **备份到仓库外**：数据库由宝塔 PostgreSQL 承载，请使用宝塔计划任务或宿主机 `pg_dump` 备份 `lylx_book_dev`；上传图片在卷 `lylx-shuxiang-test_book_test_uploads`。备份含敏感数据，不要把备份写进仓库；示例：先 `BACKUP_DIR="$HOME/book-backups" && mkdir -p "$BACKUP_DIR"`，再用 `docker run --rm -v lylx-shuxiang-test_book_test_uploads:/data -v "$BACKUP_DIR":/backup alpine tar czf /backup/uploads-$(date +%F).tar.gz -C /data .` 备份上传目录。
- **数据库连接串或账号改了**：更新 `deploy/.env` 的 `DATABASE_URL` 后执行 `docker compose -f deploy/docker-compose.test.yml up -d api` 让容器重建生效；不需要也不应在 Compose 中增加数据库服务。若宝塔把 socket 放在其他目录或文件名不同，同步修改 `deploy/docker-compose.test.yml` 中 API 的 socket 挂载源/目标与 `DATABASE_URL` 的 `host` 参数。
- **修改端口**：改 `deploy/.env` 的 `WEB_PORT` 后执行 `docker compose -f deploy/docker-compose.test.yml up -d` 重建 `web` 应用新端口映射（`restart` 不会更新端口映射），同时同步修改 `frontend/miniprogram/miniprogram/config.ts` 的 `SERVER_BASE_URL`。
- **上传图片大小**：Nginx 已设 `client_max_body_size 12m`（后端限制单张 ≤5MB，发布最多 4 张）。

## 五、目录与文件

| 路径 | 作用 |
|---|---|
| `deploy/docker-compose.test.yml` | 测试环境 Compose（仅 api + web，复用宿主机宝塔 PostgreSQL） |
| `deploy/.env.example` | 配置样例；复制为 `deploy/.env` 后使用（`.env` 不提交） |
| `frontend/admin/Dockerfile` | 多阶段构建运营后台，产物拷入 Nginx 的 `/admin/` |
| `frontend/admin/demo/` | 学生端全功能 H5 演示页（静态文件，构建时拷入 Nginx 的 `/demo/`，同源复用 `/api` 与 `/uploads`） |
| `frontend/admin/nginx.conf` | 静态资源 + `/api` `/health` `/uploads` 反向代理 |
| `frontend/miniprogram/miniprogram/config.ts` | 小程序后端地址与资源地址（部署时改 `SERVER_BASE_URL`） |
