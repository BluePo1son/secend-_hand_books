# backend · 书巷独立后端

> 当前状态：**M1 工程骨架已落地**。NestJS + Prisma + PostgreSQL 可本地运行，提供健康检查、fake 微信登录最小闭环与初始认证表迁移；不含 M2 及之后的书目、留言、预约和运营业务。

## 技术栈

- Node.js 24、pnpm 11、TypeScript 5.9
- NestJS 11（REST/JSON）
- PostgreSQL 16（Docker 本地/测试）
- Prisma 6.19（模型生成与迁移）
- Jest + Supertest + ts-jest
- ESLint 9

## 目录

```text
backend/
├─ prisma/
│  ├─ schema.prisma                 # M1 初始认证模型 User/UserSession
│  └─ migrations/                   # 只增不改的迁移历史
├─ src/
│  ├─ main.ts / bootstrap.ts        # 进程入口、全局前缀/校验/错误格式
│  ├─ app.module.ts
│  ├─ auth/                         # 学生会话、Bearer 守卫、fake code 登录
│  ├─ config/                       # 环境变量解析与校验
│  ├─ health/                       # /health/live、/health/ready
│  ├─ integrations/wechat/          # WechatLoginProvider 端口 + Fake 实现
│  ├─ prisma/                       # PrismaService
│  └─ common/                       # 统一异常响应
├─ test/                            # PostgreSQL 端到端测试
├─ docker-compose.yml               # 本地 db + api 一键启动
├─ Dockerfile
└─ .env.example
```

## 一键启动（数据库 + API）

前置：已安装并启动 Docker Desktop。

在仓库根目录执行：

```bash
docker compose -f backend/docker-compose.yml up --build
```

服务启动后：

- API 基础地址：`http://localhost:3000`
- 存活检查：`GET http://localhost:3000/health/live`
- 就绪检查：`GET http://localhost:3000/health/ready`（会执行 PostgreSQL `SELECT 1`）
- 容器启动时自动执行 `prisma migrate deploy`，随后运行 `dist/main.js`
- 停止：在根目录执行 `docker compose -f backend/docker-compose.yml down`（保留命名卷；加 `-v` 会清空本地数据）

> Compose 显式使用 `NODE_ENV=development` 与 `WECHAT_LOGIN_DRIVER=fake`，只用于 M1 本地开发；不能当作真实试运行环境。

## 本地开发

前置：Node.js 24、pnpm 11、Docker。

```bash
cd backend
cp .env.example .env
docker compose up -d db
pnpm install
pnpm prisma:migrate:deploy
pnpm start:dev
```

`.env` 只在本机创建且已被忽略，不要提交。开发默认监听 `http://localhost:3000`。

### 最小 smoke 流程

```bash
curl http://localhost:3000/health/ready

curl -X POST http://localhost:3000/api/v1/auth/wechat-login \
  -H "content-type: application/json" \
  -d '{"code":"dev-smoke-1"}'

curl http://localhost:3000/api/v1/me \
  -H "Authorization: Bearer <上一步返回的 token>"
```

M1 只实现开发用 `FakeWechatLoginAdapter`：任意非空 `code` 映射为 `fake:<code>`，不调用真实微信接口、不代表真实身份。`NODE_ENV=production` 时会拒绝 fake driver；真实 `jscode2session` 适配在 M5 前接入。

## 常用命令

| 命令 | 说明 |
|---|---|
| `pnpm start:dev` | Nest watch 开发模式 |
| `pnpm build` | `nest build` 输出 `dist/` |
| `pnpm start` | 运行已构建的 `dist/main.js` |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | 单元测试（不需要数据库） |
| `pnpm test:e2e` | 真实 PostgreSQL 端到端测试，需要先启动 db 并应用迁移 |
| `pnpm prisma:generate` | 生成 Prisma Client |
| `pnpm prisma:migrate:dev --name <name>` | 开发时创建并应用新迁移 |
| `pnpm prisma:migrate:deploy` | 部署/启动时应用既有迁移 |

## 数据库迁移

- M1 初始迁移为 `prisma/migrations/20261222032847_init_auth`，创建 `users`、`user_sessions` 与枚举/索引/外键。
- 已应用的迁移文件只追加，不手改历史。修改 `prisma/schema.prisma` 后使用 `prisma migrate dev` 生成新迁移。
- 测试会写入并清理自己创建的 fake 用户；不要对生产库运行 e2e 测试。

## M1 范围边界

- 已实现：健康检查、fake code 登录、opaque bearer token（DB 只存 SHA-256 哈希）、`/me`、登出吊销、统一错误结构、环境校验、PostgreSQL 初始迁移、单元/e2e/构建基线。
- 未实现：真实微信 `jscode2session`/内容安全、校内认证 provider、管理员登录/RBAC、任何书目/搜索/消息/预约/举报/申诉业务接口；这些按技术方案进入 M2–M4。
- 不提交：`.env`、`node_modules/`、`dist/`、`coverage/`、真实密钥与真实学生信息。

