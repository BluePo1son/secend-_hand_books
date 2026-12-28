# backend · 书巷独立后端

> 当前状态：**M2/M3/M4A 已验收；M4B 治理前后端已完成，自动化与真实代理联调通过，产品负责人人工验收未完成；2026-12-24 已完成 PRD v0.4 账号与书封改版首轮实施（学号+密码登录/注册、加密在册名册核验、修改资料与密码、书目封面来源字段）与 PRD v0.5 追加实施（卖家实拍必填：`POST /listings/images` 上传与 `/uploads` 静态服务、书目 `imageKeys` 1–4 张必填与归属校验、创建/编辑强制 `coverSource=SELLER`；全链路移除作者字段并迁移删除 `author` 列），自动化测试与 e2e 通过；同日 PRD v0.6 追加：`POST /api/v1/me/avatar` 自定义头像上传（≤5MB、JPG/PNG/WebP、`avatarUpload` 限流、替换/切回预设清理旧文件）、存量无图书目占位实拍回填脚本（`listings:backfill-images`）、补做迁移 `20261224100000_drop_listing_author` 实际删除 `listings.author` 列**。在既有认证/书目/搜索/会话/预约基础上，M4B 新增举报受理与异步内容扫描 worker、平台强制下架/永久移除、账号封禁/解封、处置记录与申诉复核、运营审计查询及 RBAC；对接见 [M4B 对接说明](../docs/design/M4B-后端前端对接说明.md)、[M4A 对接说明](../docs/design/M4-后端前端对接说明.md)，账号改版细节见 [改版方案 v0.1 实施说明](../docs/design/改版方案v0.1-实施说明.md)，运营后台现行状态与分阶段范围见 [运营后台产品基线与信息架构](../docs/design/运营后台产品基线与信息架构.md)。

## 技术栈

- Node.js 24、pnpm 11、TypeScript 5.9
- NestJS 11（REST/JSON）
- PostgreSQL 16（Docker 本地/测试）
- Prisma 6.19（模型生成与迁移）
- Argon2id（`@node-rs/argon2` 管理员密码哈希）
- Jest + Supertest + ts-jest、ESLint 9

## 一键启动（数据库 + 迁移 + 开发 seed + API）

前置：Docker Desktop 已启动。在仓库根目录：

```bash
docker compose -f backend/docker-compose.yml up --build -d
docker compose -f backend/docker-compose.yml logs -f api
```

启动完成后：

- API：`http://localhost:3000`
- 健康检查：`GET /health/live`、`GET /health/ready`（Prisma `SELECT 1`）
- 开发 seed 自动导入：演示学生、演示书目、邀请码、管理员、预约地点与预约设置
- 停止：`docker compose -f backend/docker-compose.yml down`（保留数据卷；`-v` 会清空本地数据）

> Compose 是当前本地开发联调环境（已含 M1–M4B）：`NODE_ENV=development`、fake 微信登录、fake 内容安全、邀请码校内认证、公开的开发默认管理员密码。不能用于生产。

### 一键开关（本地日常推荐）

[shuxiang.ps1](./scripts/shuxiang.ps1) 封装了 Compose 启停、健康等待与运营后台 dev 拉起，默认动作 `toggle` 即「运行中则关闭、已关闭则启动」：

| 方式 | 操作 |
|---|---|
| 双击批处理 | [toggle.cmd](./scripts/toggle.cmd)（一键开关）；另有 [start.cmd](./scripts/start.cmd)、[stop.cmd](./scripts/stop.cmd) |
| 命令行 | `powershell -ExecutionPolicy Bypass -File backend/scripts/shuxiang.ps1 [toggle\|start\|stop\|restart\|reset\|status]`（可加 `-NoAdmin` 只管后端） |

- `toggle` 会识别「半开」状态：后端容器在运行但 5173 后台掉了时，只补起运营后台，不会把后端一起关掉；`status` 会同时报告后端与 5173 后台的状态。
- `stop` 执行 Compose `down`，保留数据库与上传数据卷；不提供清卷命令，避免误删演示数据。
- `start` 等待 `/health/ready` 返回 `data.database=up` 后，以本地 `node_modules/vite/bin/vite.js` 拉起运营后台（`http://localhost:5173/admin/`），**无需安装全局 `pnpm` 或 `corepack`**。若仓库路径下的 `esbuild.exe` 被本机安全策略拦截（报 `The service was stopped: write EPIPE`），脚本会自动把它复制到 `%LOCALAPPDATA%\shuxiang-tools\esbuild.exe` 并通过 `ESBUILD_BINARY_PATH` 交给 Vite，从而正常启动 dev server；若仍失败，再打印错误详情并回退到 [serve-dist.mjs](../frontend/admin/scripts/serve-dist.mjs)，以已构建的 `dist/` 提供同源静态服务（`/api`、`/health`、`/uploads` 代理到 3000）。
- `reset` 重启 api 容器重跑 seed 恢复演示数据；`status` 查看容器与健康状态。
- 后台 dev 的 PID 记录在 `%TEMP%\shuxiang-admin-dev.pid`，`stop` 只终止本脚本启动的进程，不影响用户手动启动的服务。
- 仅改变启动方式，Compose 仍是本地开发联调环境，不能用于生产。

### 开发演示账号

| 类型 | 值 | 说明 |
|---|---|---|
| 学生账号（学号+密码） | `20230001` / `Shuxiang2026` | 对应 `demo-seller` 林同学，已认证，名下有示例书目 |
| 学生账号（学号+密码） | `20230002` / `Shuxiang2026` | 对应 `demo-buyer` 陈同学，已认证，可直接访问业务接口 |
| 名册中未注册样本 | `20230003`、`20230004`、`20230005`、`20240001` | 可用于走通「核验 → 注册 → 自动登录」 |
| 演示邀请码 | `SHUXIANG-DEMO-2026` | 仅保留给 `demo-new` 等 admin/manual 夹具账号的降级认证 |
| 管理员 | `admin` / `Shuxiang-Admin-2026!` | `SUPER_ADMIN`，可管理邀请码与审核 |
| 管理员 | `operator` / `Shuxiang-Admin-2026!` | `OPERATOR`，可审核认证/管理地点与设置 |

学生默认密码由 `SEED_STUDENT_PASSWORD` 覆盖（默认 `Shuxiang2026`）；管理员密码/邀请码可通过 `SEED_ADMIN_PASSWORD`、`SEED_OPERATOR_PASSWORD`、`SEED_INVITE_CODE` 覆盖。seed 会写入 6 条脱敏在册名册样本（`20230001–20230005、20240001`）。`POST /auth/wechat-login` 已标注 `@deprecated`，仅作开发夹具适配器，`production` 返回 404，学生端不再调用。seed 只允许非生产环境运行。

### 连通性 smoke

容器运行时：

```bash
cd backend
pnpm smoke:m2
```

真实请求健康检查、演示登录、四类列表、详情、地点、预约配置、未认证 403、邀请码兑换、管理员登录与认证队列，13 项全部 PASS 才算连通。

## 本地开发

```bash
cd backend
cp .env.example .env
docker compose up -d db
pnpm install
pnpm prisma:migrate:deploy
pnpm db:seed
pnpm start:dev
```

`.env` 已被忽略，不要提交。关键环境变量：

| 变量 | 本地/示例值 | 说明 |
|---|---|---|
| `DATABASE_URL` | 本地 PostgreSQL 连接串 | 必填 |
| `WECHAT_LOGIN_DRIVER` | `fake` | 当前开发联调仅 fake；生产拒绝 fake，真实微信登录 M5 |
| `CONTENT_SECURITY_DRIVER` | `fake` | 当前内容安全端口默认通过；真实微信内容安全 M5 |
| `CAMPUS_VERIFIER_DRIVER` | `invite` | `invite / manual / fake`；本地/Compose 用 `invite`，仅用于旧账号/D1 降级人工复核 |
| `ROSTER_HASH_SECRET` | `replace-with-a-long-random-secret` | 名册学号与核验票据的 HMAC 密钥；缺省回退开发默认值，**生产必须覆盖为长随机值** |
| `SESSION_TTL_HOURS` | `168` | 学生会话时长 |
| `ADMIN_SESSION_TTL_MINUTES` | `120` | 管理员会话绝对时长 |
| `IDEMPOTENCY_TTL_HOURS` | `24` | `POST /listings` 发布幂等记录保留时长 |
| `TRUST_PROXY_HOPS` | `0` | Express 可信反向代理跳数；直连/本地必须为 `0`。仅当 API 不直接暴露且前方正好有受控反向代理时按实际拓扑设为 `1` 等，不能盲信任意 `X-Forwarded-For` |
| `APP_TIMEZONE` | `Asia/Shanghai` | 业务时区 |
| `UPLOAD_DIR` | `uploads` | 卖家实拍图本地存储目录（相对后端工作目录）；Compose 挂载命名卷 `book_uploads` 到 `/app/uploads`，静态访问路径 `/uploads/...` |

## 常用命令

| 命令 | 说明 |
|---|---|
| `pnpm start:dev` | Nest watch 开发 |
| `pnpm build` / `pnpm start` | 构建/运行 `dist/` |
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript |
| `pnpm test` | 单元测试（无需数据库） |
| `pnpm test:e2e` | 真实 PostgreSQL e2e（先启动 db 并应用迁移） |
| `pnpm prisma:generate` | 生成 Prisma Client |
| `pnpm prisma:migrate:dev --name <name>` | 新建并应用开发迁移 |
| `pnpm prisma:migrate:deploy` | 应用既有迁移 |
| `pnpm db:seed` | 导入/重置本地演示数据（幂等，含 6 条脱敏名册样本） |
| `pnpm roster:import -- --file <csv> --version <版本> [--replace]` | 导入在册名册 CSV（列 `studentId,eligible`），只写学号 HMAC；样例见 `prisma/roster/students.sample.csv` |
| `pnpm smoke:m2` | 对运行中 API 做 13 项 HTTP 连通性验证 |
| `pnpm smoke:m3` | 对运行中 API 做 M3 非破坏性业务数据连通性验证（会登录创建会话记录；不改写书目、消息或已读游标） |
| `pnpm test:e2e -- listing-images` | 仅运行卖家实拍上传、必填与归属校验 e2e |

> **测试库隔离（重要）**：`test/setup-env.ts` 默认指向独立 `book_test`，并在启动时拒绝任何库名不以 `_test` 结尾的 `DATABASE_URL`（除非显式设 `ALLOW_NON_TEST_DATABASE=1`）。e2e 夹具为保留审计/重放断言不逐条删除；**禁止把 e2e 指向 `book_dev`**，否则“M3联调分页 / M4A联调预约 / M4B联调 / 联调演示工具书”等夹具会留在演示库并出现在小程序「工具词典」列表。运营后台 `LIVE_M4B=1` 真实代理联调测试会在 `finally` 中尽力把新建书目强制下架，避免失败中断时残留公开卡片。

## 已实现模块（M1–M4B 后端）

```text
src/
├─ auth/                    # 学号核验/注册/密码登录、bearer 会话、/me、修改资料与密码、登出（wechat-login 仅开发夹具）
├─ verification/            # 邀请码/人工/fake 校内认证、管理员审核
├─ admin-auth/              # 管理员 Argon2id 登录、HttpOnly Cookie、RBAC、CSRF 头
├─ listings/                # 发布/编辑/下架/重上架/我的发布/四类列表/详情/书名搜索
├─ conversations/           # 草稿/正式会话、文字消息、未读/已读、增量 entries、服务端预约卡片写入
├─ reservations/            # M4A 可约时段、提交预约、状态机、实时成交数、到期任务与幂等清理
├─ governance/              # M4B 举报/异步扫描、平台处置、封禁解封、申诉复核、审计查询与 RBAC
├─ catalog-config/          # 公共地点、预约设置（只做配置，不含预约创建）
├─ admin-query/             # 运营后台 Phase 2 只读查询：总览、书目/用户/预约列表与详情、审计扩展筛选与 CSV 导出
├─ audit/                   # 管理员操作审计日志（应用层只新增写入；只读查询由 governance/audit-logs 提供）
├─ integrations/
│  ├─ wechat/               # fake 登录适配器
│  └─ content-security/     # 内容安全端口 + fake 适配器
├─ common/                  # 统一错误、verified/active 守卫、cursor
└─ prisma/                  # PrismaService
```

### 权限与安全要点

- 业务读接口要求学生 `campusVerificationStatus=VERIFIED`；写接口额外要求 `status=ACTIVE`；封禁用户只读。
- 学生账号：学号只保存 `HMAC-SHA256(ROSTER_HASH_SECRET, 规范化学号)` 与脱敏形式（前4后2），密码只保存 Argon2id 哈希；登录失败统一返回 401 `AUTH_INVALID_CREDENTIALS`「学号或密码不正确」，连续 5 次失败锁定 15 分钟并返回 429 `AUTH_ACCOUNT_LOCKED`；核验票据 HMAC 签名、10 分钟有效，注册时 `timingSafeEqual` 验签并复查名册；`POST /auth/change-password` 成功后吊销其他会话。
- 新增限流策略：`studentVerify` 10 次/分、`studentRegister` 5 次/分、`studentLogin` 30 次/分（测试环境放宽到 100000 以覆盖锁定逻辑）。
- 学生 token 与管理员 token 都只存 SHA-256 哈希；管理员会话使用 `HttpOnly; SameSite=Strict; Path=/api/v1/admin` Cookie（生产才 Secure），M2 本地 HTTP 因联调需要不设 Secure。
- 所有管理员写请求（含登录）需 `x-requested-with: shuxiang-admin`；连续 5 次密码错误锁定 15 分钟，未知/禁用账号也执行 dummy Argon2 校验以降低时间枚举。`SUPER_ADMIN` 才能创建/停用邀请码，其他管理员接口由 `AdminAuthGuard + RolesGuard` 保护。
- 邀请码只存哈希，明文只在创建/seed 输出出现一次；兑换事务用行锁与唯一约束防超额/重复。
- 发布必须带 UUID `Idempotency-Key`，24h 内同键同载荷重放首次结果；编辑/上下架使用事务行锁并在锁后重算价格关系；价格范围与 `priceCents <= originalPriceCents` 由服务层 + 数据库 CHECK 双重约束。内容安全检查覆盖公开的 title/conditionNote（v0.5 起书目无 author）。
- 不返回 `openid`、`titleSearch`、密码哈希或内部字段；统一错误 `{error:{code,message,requestId}}`。

### M3 搜索与沟通要点

- 搜索只匹配在售书目的 `title_search`（NFKC/空白折叠/小写规范化，`% _ \` 字面转义），不搜作者/书况；搜索历史只在前端本地。
- 会话唯一 `(listing_id,buyer_id)`；无 entry 为草稿，不进入列表/未读。发送文字按 `clientMessageId` 永久幂等，锁顺序先 `listings` 再 `conversations`；取得锁后用数据库时钟生成 entry 时间并保持会话 `lastEntryAt` 单调，发送回复不会自动清未读。
- 消息同步内容安全 fail-closed：适配器失败返回可重试 503，不写 entry/摘要；当前仍是 fake，真实适配 M5。
- 永久幂等同 `clientMessageId` 优先于只读状态和内容安全失败：即使并发首条已写入后书目下架，迟到重试仍重放首次 entry，不重复入库、不误报 409/503。
- 基础内存限流：登录按来源 IP，其余写接口按用户；`TRUST_PROXY_HOPS` 默认 `0`，生产仅按真实受控代理层数设置。身份桶上限 50,000、最多每秒清理一次过期桶；容量耗尽时对新身份 fail-closed 返回 429，已有身份仍按自身桶计数。多实例上线需共享存储/网关限流。
- 未读数由 entry 游标实时计算；`GET /conversations` 固定 2 条参数化聚合 SQL，不逐会话 COUNT；T-14 在真实 PostgreSQL 上验证 `limit=5/20` 查询数不增长。
- `BIGSERIAL` entry id 对外统一十进制字符串；已读 `GREATEST` 单调推进；已下架/售出/强制下架/移除后历史只读，发送返回 `CONVERSATION_READ_ONLY`。
- M4A 的 `RESERVATION_CARD` 由预约创建事务服务端生成；客户端仍不能经消息接口伪造卡片，卡片为只读提交时快照（`PENDING_CONFIRMATION`）。

### M4A 预约交易要点

- `GET /config/booking` 返回服务端生成的 `Asia/Shanghai` 未来 `bookingDays` 天可约时段（每项 `start/end`）；提交预约只接收 `slotStart/locationId/note`，服务端校验网格/营业窗口/当前时间/启用地点并派生 `slotEnd`。
- `POST /listings/:id/reservations` 必须 UUID `Idempotency-Key`；短 preflight 事务校验/查重后，在事务外调用内容安全（不占连接/锁，慢提供方不会触发 Prisma 5s 事务超时），最终短事务再次幂等检查并复验后原子完成预约 `PENDING_CONFIRMATION` → 书目 `RESERVATION_PENDING` → 唯一会话/参与者 → 唯一 `RESERVATION_CARD` → 会话摘要 → 幂等记录；任一步数据库失败整体回滚，内容检测失败无表写入。并发同键均可重放同一 201，且只落一笔。
- 统一锁顺序 `listings → reservations/conversations`；部分唯一索引保证同一书目仅一笔非终态预约；失败/越权操作返回 409 `INVALID_STATE_TRANSITION` 并带最新预约状态。
- `PENDING_CONFIRMATION` 到期（`confirmationDeadline = min(createdAt + pendingTtlHours, slotStart)`）由每分钟任务/迟到操作置 `EXPIRED` 并恢复 `ON_SALE`，写系统审计；`CONFIRMED`（待交易）永不自动失效/回售，`now > slotEnd` 只派生 `isOverdue=true`，超过结束 24h 仍待交易也不自动处理。
- `completedDeals` 实时 `COUNT(reservations.status='COMPLETED')`；列表/搜索一次 `groupBy` 避免 N+1；完成只允许卖家在 `CONFIRMED` 操作一次，重复操作 409 不重复计数。
- 预约创建/动作/查询有效状态/可约时段/到期任务/幂等过期统一使用数据库时钟并截断到毫秒，避免 Node 与 PostgreSQL 主机时钟偏差；操作事务内所有查询复用同一 `tx` 连接，单连接池不会互相等待。
- 预约写接口使用 `reservationWrite` 限流策略；后台定时器在 `NODE_ENV=test` 关闭，测试通过 `ReservationsService.runExpiryOnce(now?)` 与 `runIdempotencyCleanupOnce(now?)` 注入验证。

> **验收状态：** M4A 预约交易已通过自动化、真实联调与人工验收；M4B 举报/处置/申诉/封禁/审计查询后端与运营后台真实页面已完成，自动化与真实代理联调通过，**产品负责人人工验收未完成**。运营后台 Phase 2 扩展（合同 v1.0 已冻结）已完成只读查询模块 `admin-query` 与旧列表游标分页，自动化检查通过（后端脚本 3 + Jest 16 suites/76 tests、真实 PostgreSQL e2e 19 suites/100 tests），真实浏览器/代理 live 联调与人工验收未完成。运营后台归 `frontend/admin/`，其现行能力、Phase 2 扩展与权限矩阵见[运营后台产品基线与信息架构](../docs/design/运营后台产品基线与信息架构.md)，接口合同见[运营后台 Phase 2 · API 合同](../docs/design/运营后台-Phase2-API合同.md)。

### 学号账号与平台书封要点（2026-12-24）

- 接口（前缀 `/api/v1`）：`POST /auth/student-verify`（200，票据 10 分钟）、`POST /auth/register`（201，事务内创建用户 + `ROSTER` 核验记录并自动签发会话）、`POST /auth/login`（200）、`GET /me`（新增 `studentIdMasked/completedDeals/onSaleCount`）、`PUT /me`（改昵称/预设头像；小程序 `wx.request` 不支持 PATCH 故用 PUT）、`POST /auth/change-password`（204，吊销其他会话）。v0.6 新增 `POST /me/avatar`（200，`multipart/form-data` 字段 `file`，返回 `avatarKey=/uploads/avatars/<userId>/<uuid>.<ext>` 与完整 `PublicUser`；错误码 `AVATAR_IMAGE_REQUIRED` 400 / `AVATAR_IMAGE_TOO_LARGE` 413 / `UNSUPPORTED_AVATAR_IMAGE_TYPE` 422；限流 `avatarUpload` 10 次/分；`PUT /me` 只接受预设 key，伪造上传 key 返回 422 `AVATAR_INVALID`；替换或切回预设时删除旧上传文件；`avatarKey` DTO 长度放宽至 128）。错误码与提示见 [实施说明 §3.3](../docs/design/改版方案v0.1-实施说明.md)。
- 名册：`StudentRosterService` 查询 `student_roster_entries`，为空或异常抛 503 `VERIFY_SERVICE_UNAVAILABLE`；该服务即学校官方接口适配位。`scripts/import-roster.mjs` 按 CSV `studentId,eligible` 导入，只写 HMAC，`--replace` 做整批同步。
- 校验规则（`src/auth/student-id.util.ts`）：学号去空白/大写/保留前导零、4–20 位字母数字；密码 8–20 位含字母与数字且不得与学号相同；昵称 2–12 字，默认「同学+4 位随机」；头像限定 `avatar_default|avatar_leaf|avatar_sun`。
- 书封（v0.6 更新）：`ListingView` 输出 `coverSource`、`coverImageKey` 与 `imageKeys`；新发布/编辑书目写入 `SELLER` 与实拍首图；种子与 `listings:backfill-images` 为历史/演示无图书目补写 `/uploads/listings/<sellerId>/...` 占位实拍并置 `coverSource=SELLER`（幂等）。卖家实拍经 `POST /listings/images` 落 `UPLOAD_DIR/listings/<sellerId>/<uuid>.<ext>` 并由 `/uploads` 静态服务提供；归属校验失败/文件类型或大小不符返回 422/413/415 对应错误码；限流策略 `listingImageUpload`。平台真实书封仍由小程序端本地静态资源按书名匹配并作为预览/回退。
- 验证记录：单测 13 suites / 73 tests（含 `student-id.util.spec.ts` 13 项）、真实 PostgreSQL e2e 18 suites / 95 tests（`account.e2e-spec.ts`、`listing-images.e2e-spec.ts`、v0.6 新增 `avatar-upload.e2e-spec.ts` 2 项、Phase 2 新增 `admin-query.e2e-spec.ts` 17 项与 `admin-query-rate-limit.e2e-spec.ts` 2 项）全部通过；Docker 容器实测登录、书目列表（72/72 有图且 `SELLER`）、书目封面与头像上传/静态访问 200、切回预设后旧头像 404。

### 运营后台 Phase 2 只读查询要点（2026-12-24）

- 合同依据：[运营后台 Phase 2 · API 合同](../docs/design/运营后台-Phase2-API合同.md) v1.0（D-1～D-9 全部按建议确认）。新增模块 `src/admin-query/`：`GET /admin/overview`、`GET /admin/listings`、`GET /admin/listings/:id`、`GET /admin/users`、`GET /admin/users/:id`、`GET /admin/reservations`、`GET /admin/reservations/:id`、`GET /admin/audit-logs/export`；全部显式 `@Roles(OPERATOR, SUPER_ADMIN)`，只读不写业务数据。
- 旧列表分页：`GET /admin/verifications`（`submittedAt ASC, id ASC`）、`GET /admin/invite-codes`（`createdAt DESC, id DESC`）、`GET /admin/locations`（`sortOrder ASC, name ASC, id ASC`）改为 keyset 游标 + `limit`（默认 20/最大 50），统一返回 `{items,nextCursor}` 与 `meta.total`，取消固定 200 条上限；学生端 `GET /api/v1/locations` 行为不变。
- 时间与筛选：自然日按固定 UTC+8（上海）解析，`from` 取当日 00:00+08:00、`to` 取次日 00:00+08:00（不含）；总览 `range` 默认 7 天、最大 90 天（超限 422 `OVERVIEW_RANGE_TOO_LARGE`），按日聚合且不缓存；用户搜索为昵称/脱敏学号 `ILIKE`（转义通配符）+ 精确 UUID；书目搜索仅书名；审计筛选支持 `targetType/actorType/actorId/action/keyword/from/to`，非法游标 422 `INVALID_CURSOR`。
- 审计导出：`from/to` 必填、区间 ≤31 自然日（`EXPORT_RANGE_REQUIRED`/`EXPORT_RANGE_TOO_LARGE`）、最多 5000 行（超限 422 `EXPORT_ROW_LIMIT_EXCEEDED`）；输出 UTF-8 BOM + CRLF 的 RFC4180 CSV，文本单元格中和公式注入前缀；`Cache-Control: no-store`；成功写入审计 `AUDIT_LOG_EXPORTED`（`targetType=AUDIT_LOG`）；列表/详情/总览不写审计。
- 限流与敏感字段：新增 `adminRead`（300 次/分）与 `adminAuditExport`（10 次/分）策略；用户详情不返回认证 `statement`，列表/详情字段按合同白名单输出，详情关联列表各截取最近 20 条，批量 `groupBy` 避免 N+1。
- 验证记录：`tsc`、`eslint`、`nest build` 通过；真实 PostgreSQL e2e 新增 `test/admin-query.e2e-spec.ts`（17 项：总览/书目/用户/预约/审计筛选导出/旧列表分页/权限/错误码/公式注入中和）与 `test/admin-query-rate-limit.e2e-spec.ts`（2 项），全量 18 suites / 95 tests 通过。

### 当前明确未做

- 真实微信 `jscode2session`、真实微信内容安全、对象存储（M5，依赖 AppID）。
- 真实生产同源反代与 HTTPS、完整验收证据矩阵仍待后续阶段；不把开发环境自动化通过写成生产或人工验收通过。
- 人工认证的文件上传：当前人工 provider 收 5–500 字说明供审核；真实材料上传在部署/隐私方案确定后补充。
- 图片内容安全审核、自动压缩/裁剪、违规图片下架与对象存储迁移：v0.5 仅实现格式、大小、归属校验与本地磁盘存储。

## 数据库迁移

- `20261222032847_init_auth`：M1 `users`、`user_sessions`。
- `20261222055851_m2_access_listings`：M2 管理员/会话、认证/邀请码、书目、地点、设置、审计；追加价格范围、原价关系、文本长度、邀请码次数与非负排序 CHECK。
- `20261222064426_m2_idempotency_admin_lock`：发布幂等记录表 + 管理员失败次数/锁定截止时间字段。
- `20261223014521_m3_search_conversations`：会话/参与者/entry 表、BIGSERIAL 条目、幂等唯一键、类型/长度/摘要 CHECK 与未读覆盖索引。
- `20261223064252_m4a_reservations`：`reservations` 表/枚举、外键、列表与到期索引、部分唯一 active 预约索引、时间/文本/状态一致性 CHECK；不改 M1–M3 历史迁移或数据。
- `20261223084337_m4b_governance`：新增 `reports`、`content_scan_tasks`、`enforcement_cases`、`appeals` 与治理枚举、外键/索引、文本/证据/生命周期 CHECK、未决举报/未决申诉部分唯一索引及扫描任务 `UNIQUE(target_type,target_id)`；保持 M1–M4A 历史迁移、数据与 M3 覆盖索引不变。
- `20261224060000_account_student_roster_cover`：`VerificationMethod` 加 `ROSTER`；新增 `ListingCoverSource { PLATFORM, SELLER }`；`users` 加学号哈希/脱敏学号/密码哈希/失败计数/锁定截止/改密时间；`listings` 加 `cover_source/cover_image_key/image_keys`；新建 `student_roster_entries` 及其索引。注：本机 Windows `prisma migrate dev` 的 schema-engine 连库失败（退出码 5），该迁移为手写 SQL 经 `psql` 应用并登记 `_prisma_migrations`；正常环境应使用 `prisma migrate deploy`。
- `20261224090000_listing_seller_images`（v0.5）：**保留** `listings.author` 历史列并 `SET DEFAULT ''`，重建 `listings_text_lengths_check`（仅约束 title/condition_note），并把已有图片的书目回填 `cover_source='SELLER'`/`cover_image_key`；`cover_source`、`cover_image_key`、`image_keys` 沿用上一迁移已建字段。本机同样为手写 SQL 经 `psql` 应用并登记 `_prisma_migrations`。
- `20261224100000_drop_listing_author`（v0.6）：`ALTER TABLE "listings" DROP COLUMN IF EXISTS "author"`，彻底落地 v0.5 声明的作者列删除；本机同样经 `psql` 应用并登记 `_prisma_migrations`。

### M4B 治理后端要点

- 举报/申诉只先落库受理 + 同事务 `content_scan_tasks(PENDING)`，**不调用同步内容安全**；worker `FOR UPDATE SKIP LOCKED` 单条领取，失败按 1/5/15/60/240/360 分钟退避，成功 PASSED/FLAGGED 只改 scanStatus，绝不自动处罚/封禁/驳回、不改原文。开发/生产 60 秒轮询，test 不启动定时器，直接调用 `GovernanceScanService.processDueTasks(now)` 注入时钟。
- 处置/封禁统一 `listings → reservations` 锁序；有 PENDING_CONFIRMATION/CONFIRMED 时锁预约并置 `CANCELLED,cancelledBy=PLATFORM,cancelReason='平台处置'`，不回售；书目置 `FORCE_DELISTED/REMOVED`，写 `enforcement_cases(ACTIVE)` 与审计。`REMOVED` 不重复建单；恢复只可由 SUPER_ADMIN 接受申诉后经后台接口完成（ON_SALE 需内容重检通过且卖家未封禁；否则可选 FORCE_DELISTED）。
- RBAC：OPERATOR 可举报处理、强制下架、查询/处理申诉（仅驳回）；SUPER_ADMIN 独享永久移除、封禁/解封、接受申诉恢复、撤销处置；`GET /admin/audit-logs` 两角色只读分页追加日志。封禁用户仍可只读及提交本人申诉，不能发布/举报/交易；解封不自动恢复书目。
- 新限流策略 `reportCreate`/`appealCreate`/`adminGovernanceWrite` 沿用 RateLimitGuard 与 TRUST_PROXY_HOPS；后台处置必须 UUID Idempotency-Key，24h 幂等响应与业务/审计同事务，同键并发等待并重放。
- 验证记录：后端单元 12 suites/59 tests；真实 PostgreSQL e2e 12 suites/65 tests（M4B 新增 5 项，M1–M4A 全部回归）；运营后台自动化与真实代理联调通过（记录见 [M4B 对接说明 §9](../docs/design/M4B-后端前端对接说明.md)，含 admin 23 项通过、3 个 live 默认跳过与 `LIVE_M4B=1` 全链路）；**产品负责人人工验收未完成**。Phase 0 仅修订文档，未重跑这些测试/联调。
- 已应用迁移不手改；修改 `prisma/schema.prisma` 后生成新迁移。生产不执行 seed。不提交 `.env`、`node_modules/`、`dist/`、`coverage/`、真实密钥或真实学生信息。
