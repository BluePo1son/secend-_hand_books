# 运营后台 · M2 前端演示

仅限本校授权运营人员使用的内部 Web。当前已通过 Vite 同源代理真实联调 M2 管理员登录/登出/会话恢复、认证审核、邀请码管理、预约地点与预约设置；M4 举报/申诉/处置/审计只做明确标注的静态占位，不请求不存在的端点。

## 本地运行

前置：Node.js 24、pnpm 11（可用会话 bundled Node/pnpm），后端 API 已在 `http://localhost:3000` 启动且 healthy。

```powershell
cd frontend/admin
pnpm install
pnpm dev
```

- 开发地址：`http://localhost:5173/admin/`（也支持 `127.0.0.1`）。
- `pnpm build` 后 `pnpm preview`：预览地址 `http://localhost:4173/admin/`；`vite.config.ts` 的 `server.proxy` 与 `preview.proxy` 都把 `/api`、`/health` 同源转发到 `http://localhost:3000`。
- 本地管理员/运营账号和密码来自后端 seed 与 [`M2 后端前端对接说明`](../../docs/design/M2-后端前端对接说明.md)，**只用于本地联调**。前端源码、环境样例、构建产物中不包含默认账号口令；登录页也不预填凭据。连续失败 5 次会触发后端 15 分钟锁定。
- `pnpm preview` 只是本地同源预览；生产需要反向代理同源转发 `/api`、`/health` 到 API，并启用 HTTPS，不在本轮部署范围。

## 安全与接口约定

- 所有 fetch 使用相对路径，并始终带 `credentials: 'include'`。管理端不使用 `VITE_API_BASE_URL` 直连跨域后端，避免 Cookie 无法保存/CORS 失败。
- 登录后服务端下发 `shuxiang_admin_session` HttpOnly Cookie；前端无法读取也不保存 Cookie/token 到 localStorage/sessionStorage。页面刷新通过 `GET /api/v1/admin/auth/me` 恢复会话；受保护接口 401 时清空内存态并回登录页。
- 所有写请求（包括 `POST /admin/auth/login`、`POST /admin/auth/logout`，以及 PATCH/POST 业务写）统一由客户端添加 `x-requested-with: shuxiang-admin`；与 M2 对接说明和真实后端一致，登录也必须带该头。
- 管理员登录前端校验与后端 DTO 对齐：账号去首尾空白后 1–80 字符、密码原样 1–200 字符；会话过期严格按 `ADMIN_AUTH_INVALID_SESSION` / `ADMIN_AUTH_REQUIRED` 错误码判断，不解析文案。
- 各列表/配置页用请求序号协调器保护并发：切换筛选、手动刷新或写操作开始/完成后会使旧的 GET 失效，旧响应不能覆盖新保存/新切换的状态。
- 邀请码明文只在 `POST /admin/invite-codes` 成功响应中出现一次；仅保存在创建结果弹窗的 React 内存态，关闭即清，不落本地存储、不打印日志；列表不会显示或返回明文。
- RBAC 以后端为准：`SUPER_ADMIN` 与 `OPERATOR` 都可审核认证、管理地点/预约配置；邀请码菜单、页面与请求只对 `SUPER_ADMIN` 开放，`OPERATOR` 直接访问 `#/invite-codes` 显示无权限占位且不发请求，真调接口由后端返回 403 `FORBIDDEN`。

## 路由

| Hash 路由 | 页面 | 真实接口 |
|---|---|---|
| `#/login` | 管理员登录 + M1 `/health/ready` 检查 | `POST /api/v1/admin/auth/login`、`GET /health/ready` |
| 全局 | 会话恢复/退出 | `GET /api/v1/admin/auth/me`、`POST /api/v1/admin/auth/logout` |
| `#/verifications` | 认证审核：状态筛选、通过、填写原因驳回 | `GET /api/v1/admin/verifications?status=`、`POST …/:id/approve`、`POST …/:id/reject` |
| `#/invite-codes` | 邀请码创建/列表/启停（仅 SUPER_ADMIN） | `GET/POST /api/v1/admin/invite-codes`、`PATCH …/:id` |
| `#/locations` | 地点列表、新建、编辑、启停、排序 | `GET/POST /api/v1/admin/locations`、`PATCH …/:id` |
| `#/booking` | 预约参数读取/校验/保存 | `GET/PATCH /api/v1/admin/settings/booking` |
| `#/reports`、`#/appeals`、`#/enforcement`、`#/audit` | M4 静态占位 | **不发请求** |

## 检查与测试

```powershell
cd frontend/admin
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

- Vitest 覆盖同源 API 客户端的 URL/credentials/CSRF/204/错误映射、后台表单校验、路由归一化与角色菜单可见性。普通 `pnpm test` 会跳过可选真实联调用例。
- **真实代理联调（可选）**：保持后端与 `pnpm dev` 运行，在当前 PowerShell 设置 `LIVE_ADMIN=1`、`LIVE_ADMIN_PASSWORD`、`LIVE_OPERATOR_PASSWORD` 三个环境变量（口令不写入仓库），运行 `pnpm exec vitest run src/services/live-proxy.test.ts`。它会经真实 Vite 代理验证 Cookie 登录/恢复/登出、认证列表、邀请码创建/一次性明文/停用、地点创建/编辑/启停与恢复、预约设置保存/恢复、OPERATOR 的 403 RBAC。测试会在本地库留下一个已停用临时邀请码、临时地点与若干审计记录；无删除接口，测试结束不会删除这些历史记录。
- **审核通过/驳回真实成功路径**：默认 Compose 是 `CAMPUS_VERIFIER_DRIVER=invite`，无法创建 `PENDING` 人工申请。验收时按用户授权短暂用同一后端镜像、`CAMPUS_VERIFIER_DRIVER=manual` 环境变量启动临时实例，由 `src/services/live-manual.test.ts` 经真实 Vite 代理提交两条文字认证并验证通过/驳回及学生侧状态；结束后移除临时实例并恢复默认主 API。该可选用例仅设置 `LIVE_MANUAL=1`、`LIVE_ADMIN_PASSWORD` 时运行，不属于普通单测。

## 手动验收步骤

1. 启动默认后端与 `pnpm dev`，打开 `http://localhost:5173/admin/`。登录页应显示 M1 连通性检查为“API 与数据库已连通”。账号口令从对接说明读取；不要向聊天或截图外泄。
2. 用 `admin` 登录，浏览器 Network 查看登录请求带 `x-requested-with`、响应 `Set-Cookie` 含 `HttpOnly; SameSite=Strict; Path=/api/v1/admin`；Application/DevTools 中 localStorage/sessionStorage 不应出现管理员 token。刷新页面仍留在后台（`/auth/me` 200）。
3. “认证审核”：默认待审核可能为空（默认 invite 不产生 pending）；切到已通过可见邀请码自动认证记录。通过/驳回表单只在 `PENDING` 记录出现。要有真实待审核记录，用 `manual` driver 临时实例按上述方式验收。
4. “邀请码管理”：SUPER_ADMIN 可见并创建（北京时间过期时间转换 ISO UTC）；创建成功弹窗显示一次性明文，可复制；关闭后列表不再有明文；停用/重新启用生效。退出后用 `operator` 登录：菜单无邀请码，直接访问 `#/invite-codes` 显示 403 占位且 Network 无请求。
5. “预约地点”：新建/编辑/启停/排序保存后刷新仍生效；重名提示来自 `LOCATION_NAME_TAKEN`。无删除接口，不要期待删除按钮。
6. “预约设置”：输入越界或开始时间不晚于结束时间等应报错；合法保存后重新读取一致。测试后建议恢复原 seed 配置；M4 预约页仍为静态占位。
7. 逐个打开 M4 菜单占位，确认页面明确“后续开放 · M4”且 Network 无举报/申诉/处置/审计接口请求。
8. 点“退出登录”：请求带 CSRF 头、204，回到登录页；刷新或后退不能恢复后台界面。

## 已知限制

- 真实管理端页面登录后的浏览器人工点击未由自动化工具有密码输入权限；本项目以真实 Vite 代理 + 真实后端服务层联调覆盖 HTTP 行为，浏览器视觉/交互仍需你按上面手动步骤确认。
- 认证审核列表/邀请码/地点/设置无分页（后端最多返回 200 条/全量）；错误、空态、加载态分别呈现。
- Vite 构建当前约 1.05 MB JS（gzip 约 336 KB），超过项目在 `vite.config.ts` 配置的 800 KB chunk 提示阈值但不影响构建成功；未为内部后台强行拆包。
- 不提供举报/申诉/处置/封禁/审计查询、真实图片、消息/预约等 M4/M3 能力。
