# 运营后台 · 准入配置与治理工作台

仅限本校授权运营人员使用的内部 Web。管理员登录/登出/会话恢复、认证审核、邀请码管理、预约地点与预约设置保持；举报队列/详情与纯文本原文、处置（强制下架/永久移除按角色）、申诉复核（运营人员驳回；超级管理员接受并恢复在售/强制下架）、账号封禁/解封（仅超级管理员）与只读审计日志均接入真实后端。**当前 M4B 运营后台自动化与真实代理联调通过，产品负责人人工验收未完成；Phase 2 扩展（运营总览、书目/用户/预约只读查询、账号治理用户搜索、审计扩展筛选与 CSV 导出）已按合同 v1.0 完成前后端实现与自动化检查，真实浏览器/代理 live 联调与人工验收未完成。**现行页面、权限、业务域目标与 Phase 2 范围统一见[运营后台产品基线与信息架构](../../docs/design/运营后台产品基线与信息架构.md)，接口细节见[Phase 2 API 合同](../../docs/design/运营后台-Phase2-API合同.md)。

Phase 1 已完成体验与测试加固：菜单按业务域分组并移除里程碑/演示文案；筛选、已加载页数与详情 ID 写入 hash URL；列表/配置请求收敛到统一 hook 与加载/空/错误态，全局 ErrorBoundary 兜底；高危操作补齐二次确认；审计客户端不再伪造 total；路由级懒加载并拆分 React vendor（构建无 chunk 告警）；后端管理员登录增加 IP 级限流；新增 jsdom 组件测试与真实浏览器冒烟并接入 CI。

Phase 2 已按合同 v1.0 接入：新增运营总览（`#/overview`）、用户管理（`#/users`）、书目管理（`#/listings`）、预约查询（`#/reservations`）4 页；账号治理页支持只读搜索用户、设为目标与 `?id=` 深链摘要；审计日志支持操作者/动作/关键词/日期筛选与 CSV 导出（确认弹窗、≤31 自然日、错误码映射）；认证审核/邀请码/预约地点改用 keyset 游标分页并显示 `meta.total` 与「加载更多」。菜单分组为：总览 / 用户与准入 / 内容与交易 / 风险与治理 / 审计。

## 界面风格与组件规范

2026-12-25 完成整体界面改版：采用「墨绿侧栏 × 暖白工作区」与翡翠绿主强调色，统一页面标题层级、卡片投影、表格/表单/弹窗/按钮/标签/状态提示等组件规范；首页概览新增自绘 SVG 按日趋势折线图并优化待办与指标卡层级，登录页改为左右分栏。**仅改视觉与组件样式，业务功能、交互逻辑、路由、接口和数据结构未变**；设计令牌集中在 `src/main.tsx`（Ant Design 主题）与 `src/styles.css`（CSS 变量），菜单图标为内联 SVG 组件 `src/components/NavIcon.tsx`，未引入新依赖。完整规范与验证记录见[运营后台界面改版规范](../../docs/design/运营后台-界面改版规范.md)。2026-12-25 追加字体专项：侧栏菜单升至 15px/36px 行高、正文基准 15px、页头标题 26px，字体栈优先本机 `MiSans` 并逐级回退到圆润柔和的系统无衬线字体，不加载外部字体；其余配色、布局与交互不变，详见规范 §7。

## 本地运行

前置：Node.js 24、pnpm 11（可用会话 bundled Node/pnpm），后端 API 已在 `http://localhost:3000` 启动且 healthy。

> 登录页显示「无法连接后端服务，请确认 API 已启动」时，先确认 `http://localhost:5173/admin/` 能否打开：5173 是 Vite 开发服务器，它停止后页面上的旧标签页点击「重新检查连接」也会报同一句网络错误（此时后端 `/health/ready` 可能完全正常）。请在**自己的终端**执行 `pnpm dev`，或双击 `backend\scripts\start.cmd`（脚本会同时检查/启动后端与后台）；由外部代理会话临时拉起的进程可能在会话结束时被回收。

```powershell
cd frontend/admin
pnpm install
pnpm dev
```

- 开发地址：`http://localhost:5173/admin/`（也支持 `127.0.0.1`）。
- `pnpm build` 后 `pnpm preview`：预览地址 `http://localhost:4173/admin/`；`vite.config.ts` 的 `server.proxy` 与 `preview.proxy` 都把 `/api`、`/health`、`/uploads` 同源转发到 `http://localhost:3000`。
- 本地管理员/运营账号和密码来自后端 seed 与 [`M2 后端前端对接说明`](../../docs/design/M2-后端前端对接说明.md)，**只用于本地联调**。前端源码、环境样例、构建产物中不包含默认账号口令；登录页也不预填凭据。连续失败 5 次会触发后端 15 分钟锁定。
- `pnpm preview` 只是本地同源预览；生产/测试反向代理必须同源转发 `/api`、`/health`、`/uploads` 到 API（三个路径缺一会导致接口或实拍图/头像 404），生产对外还需 HTTPS。仓库自带测试编排见 [deploy/README.md](../../deploy/README.md)，应优先复用其中的 [nginx.conf](./nginx.conf)。

## 安全与接口约定

- 所有 fetch 使用相对路径，并始终带 `credentials: 'include'`。管理端不使用 `VITE_API_BASE_URL` 直连跨域后端，避免 Cookie 无法保存/CORS 失败。开发/预览代理目标可用 `ADMIN_PROXY_TARGET` 覆盖（默认 `http://localhost:3000`），`/api`、`/health`、`/uploads` 走同一代理；E2E 使用独立 API 端口与 Vite 端口，不复用开发实例。
- 登录后服务端下发 `shuxiang_admin_session` HttpOnly Cookie；前端无法读取也不保存 Cookie/token 到 localStorage/sessionStorage。页面刷新通过 `GET /api/v1/admin/auth/me` 恢复会话；受保护接口 401 时清空内存态并回登录页。
- 所有写请求（包括 `POST /admin/auth/login`、`POST /admin/auth/logout`，以及 PATCH/POST 业务写）统一由客户端添加 `x-requested-with: shuxiang-admin`；与 M2 对接说明和真实后端一致，登录也必须带该头。
- 管理员登录前端校验与后端 DTO 对齐：账号去首尾空白后 1–80 字符、密码原样 1–200 字符；会话过期严格按 `ADMIN_AUTH_INVALID_SESSION` / `ADMIN_AUTH_REQUIRED` 错误码判断，不解析文案。
- 请求统一经 `useLatestResource`（普通列表/单对象）与 `useCursorList`（举报、申诉、审计游标分页）协调：内部继续用请求序号使切换筛选、刷新或写后失效的旧 GET 不能覆盖最新状态；游标列表按 URL 的 `pages` 顺序恢复已加载页并去重。页面统一使用加载/空/错误态，错误保留 `code/requestId`，全局 `AppErrorBoundary` 兜底渲染异常。
- 邀请码明文只在 `POST /admin/invite-codes` 成功响应中出现一次；仅保存在创建结果弹窗的 React 内存态，关闭即清，不落本地存储、不打印日志；列表不会显示或返回明文。
- RBAC 以后端为准：`SUPER_ADMIN` 与 `OPERATOR` 都可审核认证、管理地点/预约配置；邀请码与账号治理菜单、页面只对 `SUPER_ADMIN` 开放，`OPERATOR` 直达 `#/invite-codes` 或 `#/enforcement` 显示无权限页且不发相关请求，真调接口由后端返回 403 `FORBIDDEN`。
- 管理员登录有账号级失败锁定（5 次锁 15 分钟）与后端 IP 级 `adminLogin` 限流（默认 30 次/分钟/IP，429 `RATE_LIMITED` + `Retry-After`）；内存桶单进程生效，真实客户端 IP 依赖 `TRUST_PROXY_HOPS`，校园 NAT 下阈值需结合运行监控评估。

## 路由

Hash 路径后支持 `?query`，保持 `#/` 与 base `/admin/`。URL 只保存枚举筛选、已加载游标页数 `pages`（1–20）与 UUID `id`，不保存举报/申诉原文、昵称、token 等敏感数据；非法枚举回退默认值，非法 UUID 忽略。

- 举报：`#/reports?status=OPEN&scanStatus=ALL&pages=2&id=<uuid>`；申诉：`#/appeals?status=SUBMITTED&scanStatus=ALL&pages=2&id=<uuid>`；认证：`#/verifications?status=PENDING&pages=2`；邀请码/地点：`?pages=2`。
- 运营总览：`#/overview?range=7|30|90`（默认 7 天，按上海自然日计算 `from/to`）。
- 用户管理：`#/users?q=&status=&verification=&pages=2&id=<uuid>`；书目管理：`#/listings?q=&status=&category=&sellerId=<uuid>&from=YYYY-MM-DD&to=YYYY-MM-DD&pages=2&id=<uuid>`；预约查询：`#/reservations?status=&listingId=&buyerId=&sellerId=&from=&to=&slotDate=&pages=2&id=<uuid>`。非 UUID 的 `sellerId/listingId/buyerId/sellerId` 会被忽略且不应用该筛选。
- 审计：`#/audit?targetType=REPORT&actorType=ADMIN&actorId=<uuid>&action=USER_BANNED&keyword=&from=&to=&pages=2`；导出使用当前筛选，`from/to` 缺省最近 7 天，跨度 >31 自然日在确认前拦截，命中 >5000 行由后端 422 `EXPORT_ROW_LIMIT_EXCEEDED` 提示缩小范围。
- 加载更多会追加真实下一页并以 `pages` 替换当前历史项，刷新/分享恢复前 N 个游标页；筛选变化重置 `pages=1` 并关闭详情。`pages` 仅是已加载页数，不是后端页码。
- 账号治理：`#/enforcement?id=<uuid>&source=report-user|report-seller|appeal|search|manual`。`?id=` 存在时调用 `GET /admin/users/:id` 读取服务端最新摘要（昵称、脱敏学号、账号状态、封禁时间/原因与统计）；昵称/状态摘要仍不写 URL。页面内可按昵称/脱敏学号/完整 UUID 只读搜索并「设为目标」（最多 10 条）。
- 举报/申诉 `id` 从当前筛选与已加载的真实列表结果中匹配打开详情；不在当前结果时显示可恢复提示，不伪造详情、不新增按 ID 查询接口。
- 用户/书目/预约详情只读展示服务端数据；书目详情内处置/预约/举报为最近 20 条并明确标注，不新增编辑、删除、主动处置或预约状态修改入口。

| Hash 路由 | 页面 | 真实接口 |
|---|---|---|
| `#/login` | 管理员登录 + M1 `/health/ready` 检查 | `POST /api/v1/admin/auth/login`、`GET /health/ready` |
| 全局 | 会话恢复/退出 | `GET /api/v1/admin/auth/me`、`POST /api/v1/admin/auth/logout` |
| `#/overview` | 运营总览：实时快照指标、待办队列（跳认证/举报/申诉）、按日趋势（7/30/90 天） | `GET /api/v1/admin/overview?from=&to=` |
| `#/users` | 用户管理：昵称/脱敏学号/用户 ID 搜索、状态/认证/日期筛选、只读详情（不含认证说明原文） | `GET /api/v1/admin/users`、`GET /api/v1/admin/users/:id` |
| `#/listings` | 书目管理：仅书名搜索、状态/分类/卖家/日期筛选、只读详情（成色说明、实拍图、最近 20 条处置/预约/举报） | `GET /api/v1/admin/listings`、`GET /api/v1/admin/listings/:id` |
| `#/reservations` | 预约查询：状态/书目/买家/卖家/创建日期/面交日期筛选、只读详情（地点快照、备注、取消/拒绝原因、脱敏学号） | `GET /api/v1/admin/reservations`、`GET /api/v1/admin/reservations/:id` |
| `#/verifications` | 认证审核：状态筛选、keyset 分页（总数 + 加载更多）、通过、填写原因驳回 | `GET /api/v1/admin/verifications?status=&cursor=&limit=`、`POST …/:id/approve`、`POST …/:id/reject` |
| `#/invite-codes` | 邀请码创建/列表/启停（仅 SUPER_ADMIN；keyset 分页） | `GET/POST /api/v1/admin/invite-codes`、`PATCH …/:id` |
| `#/locations` | 地点列表（keyset 分页）、新建、编辑、启停、排序 | `GET/POST /api/v1/admin/locations`、`PATCH …/:id` |
| `#/booking` | 预约参数读取/校验/保存 | `GET/PATCH /api/v1/admin/settings/booking` |
| `#/reports` | 举报队列/详情：状态与 scanStatus 筛选、FLAGGED 优先标记、纯文本原文/目标公开摘要、处理结论、按角色强制下架/永久移除并归档 | `GET /api/v1/admin/reports`、`POST …/reports/:id/resolve`、`POST …/listings/:id/force-delist\|permanently-remove`（UUID `Idempotency-Key`） |
| `#/appeals` | 申诉列表/详情与处置依据/证据文本；OPERATOR 驳回，SUPER_ADMIN 接受并恢复；FLAGGED 仅优先复核 | `GET /api/v1/admin/appeals`、`POST …/appeals/:id/decide` |
| `#/enforcement` | 账号治理（仅 SUPER_ADMIN；OPERATOR 直达 403 不发请求）：页内搜索用户并设为目标、`?id=` 深链读取服务端摘要，封禁必填原因/依据/引用，解封二次确认且不恢复书目 | `GET /api/v1/admin/users?q=`、`GET /api/v1/admin/users/:id`、`POST /api/v1/admin/users/:id/ban`、`POST …/users/:id/unban` |
| `#/audit` | 只读审计：目标/操作者/动作/关键词/日期筛选、游标加载更多、CSV 导出（确认弹窗 + 留痕说明）；无编辑/删除 | `GET /api/v1/admin/audit-logs?...`、`GET /api/v1/admin/audit-logs/export?...` |

## 检查与测试

```powershell
cd frontend/admin
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

- Vitest 单元与组件测试（`src/**/*.test.ts|tsx`）覆盖同源 API 客户端/错误码/requestId、契约分页映射（审计无 total、列表 `meta.total` 缺失报错而非伪造）、表单校验、hash/query/history 状态、角色可见性、请求竞态、ErrorBoundary、加载/空/错误态、AuthProvider 会话失效、登录页、举报/申诉/账号治理/预约设置/邀请码/地点/认证审核交互、运营总览/用户管理/书目管理/预约查询、审计扩展筛选与 CSV 导出确认/区间拦截/错误映射，以及高危确认取消/提交。jsdom 测试使用 Testing Library 与受控 API 替身验证 UI 逻辑，不冒充真实联调；普通 `pnpm test` 继续跳过 3 个可选 live 文件。2026-12-28 实测：29 个测试文件中共 26 个通过 / 3 个 live 文件跳过、**75 项通过 / 3 项 live 跳过**，`pnpm build` 无 chunk 告警（最大 JS 372.10 kB，gzip 126.55 kB）。
- **M4B 真实代理全流程（可选）**：保持当前 M4B 后端与 `pnpm dev --host 127.0.0.1 --port 5173` 运行，在当前 PowerShell 设置 `LIVE_M4B=1`、`LIVE_ADMIN_PASSWORD`、`LIVE_OPERATOR_PASSWORD`（仅本地 seed 演示口令，不写入仓库；可用 `LIVE_INVITE_CODE` 覆盖默认邀请码），运行 `pnpm exec vitest run src/services/live-m4b-proxy.test.ts`。实际经 Vite 同源 `/api` 代理与 HttpOnly Cookie 验证：学生真实举报（`Idempotency-Key` 重放/冲突/未决防重/HTML+链接按纯文本）→ 角色权限 → OPERATOR 强制下架但不能永久移除/封禁/解封/接受恢复 → SUPER 永久移除并归档 → 学生只读记录/跨用户404/提交申诉（重复409、申诉期间仍隐藏）→ OPERATOR 驳回且处置维持 → 再次申诉 → SUPER 接受恢复在售 → SUPER 封禁级联下架/幂等/封禁用户可读且可申诉但不能新举报 → 解封不恢复书目/幂等 → 审计 targetType/requestId/非法游标400 → 退出。**残留数据**：每次创建一次性认证学生、两条 `M4B联调 ...` 测试书目、举报/申诉/处置/封禁解封审计；无删除接口，主书目最后被强制下架、第二条运营强制下架，均不在公开列表，留在本地开发库；失败重试可能额外留下一次性用户/测试书。
- **M2 真实代理回归（可选）**：设置 `LIVE_ADMIN=1` 与两个管理员口令后运行 `pnpm exec vitest run src/services/live-proxy.test.ts`，经同一 Vite 代理验证 Cookie、认证列表、邀请码、地点、预约设置恢复与 OPERATOR RBAC；会留下临时停用邀请码/地点/审计记录，无删除接口。
- **审核通过/驳回真实成功路径**：默认 Compose 是 `CAMPUS_VERIFIER_DRIVER=invite`，无法创建 `PENDING` 人工申请。验收时按用户授权短暂用同一后端镜像、`CAMPUS_VERIFIER_DRIVER=manual` 环境变量启动临时实例，由 `src/services/live-manual.test.ts` 经真实 Vite 代理提交两条文字认证并验证通过/驳回及学生侧状态；结束后移除临时实例并恢复默认主 API。该可选用例仅设置 `LIVE_MANUAL=1`、`LIVE_ADMIN_PASSWORD` 时运行，不属于普通单测。

### 真实浏览器冒烟（Playwright）

浏览器用例位于 `e2e/phase1-critical-flows.spec.ts`，覆盖：登录/错误提示/真实 401 会话失效回登录；举报筛选、纯文本详情、二次确认取消/确认、真实强制下架并归档；运营驳回 → 卖家再申诉 → 超级管理员确认接受恢复在售；审计目标筛选、requestId 与刷新保留筛选。用例经**真实 Vite 代理 + NestJS API + PostgreSQL + HttpOnly Cookie** 执行，测试夹具通过真实学生/管理员 API 创建一次性数据，不拦截/伪造接口响应。

本地运行前置（凭据只放一次性环境变量，不写仓库；测试库必须复用一次性/独立库，用例只允许库名以 `_test` 结尾）：

```powershell
# 1) 准备独立测试库并写入一次性 E2E 凭据（示例占位，按实际本地测试库连接填写）
$env:DATABASE_URL = 'postgresql://<user>:<password>@localhost:5432/book_test?schema=public'
$env:NODE_ENV = 'development'
$env:SEED_ADMIN_PASSWORD = '<一次性测试管理员口令>'
$env:SEED_OPERATOR_PASSWORD = '<一次性测试运营口令>'
$env:SEED_INVITE_CODE = '<一次性测试邀请码>'
Push-Location ../../backend
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm db:seed
pnpm build
Pop-Location

# 2) 浏览器与用例同源环境：E2E_* 与 SEED_* 使用同一组一次性值
$env:E2E_ADMIN_PASSWORD = $env:SEED_ADMIN_PASSWORD
$env:E2E_OPERATOR_PASSWORD = $env:SEED_OPERATOR_PASSWORD
$env:E2E_INVITE_CODE = $env:SEED_INVITE_CODE
$env:NODE_ENV = 'development'
$env:WECHAT_LOGIN_DRIVER = 'fake'
$env:CONTENT_SECURITY_DRIVER = 'fake'
$env:CAMPUS_VERIFIER_DRIVER = 'invite'
$env:TRUST_PROXY_HOPS = '0'
# 本机可复用已安装 Edge（也可先运行 pnpm exec playwright install chromium）
$env:PLAYWRIGHT_CHANNEL = 'msedge'
pnpm test:e2e
```

- Playwright 自动启动独立的真实后端（默认 `127.0.0.1:3100`）与 Vite（`127.0.0.1:5174`，代理到 3100），与开发用 3000/5173 隔离；`reuseExistingServer=false`，不会复用错误数据库或旧构建。`pnpm build` 需先生成最新 `backend/dist/main.js`。
- `ci.yml` 的 admin job 自带 PostgreSQL 16 服务；运行期用 `openssl rand` 生成一次性管理员/运营口令与邀请码并只经 `GITHUB_ENV` 传递；执行迁移、seed、后端构建、Chromium 安装与 `pnpm test:e2e`，失败时上传 `test-results`/`playwright-report`（保留 7 天）。本地运行会在独立测试库留下一次性用户、书目、举报/申诉/审计测试数据（无删除接口，勿指向开发/生产库）。
- 上述四路径自动化通过只算浏览器级冒烟/联调证据，不等于产品负责人人工验收或视觉验收。

## 手动验收步骤

**M4B 治理增补**：① `admin` 登录后逐个打开“举报与处置 / 申诉复核 / 账号治理 / 审计日志”，无“后续开放”占位；`operator` 登录应看不到“账号治理”，直达 `#/enforcement` 只显示 403 且 Network 无 ban/unban 请求。② 学生举报书目/用户/消息后，后台“举报与处置”按待处理/FLAGGED 筛选找到记录，核对公开摘要、举报人昵称/ID、原因说明与消息原文为纯文本（含 `<script>`/链接字样不执行、不可点，无附件上传/富文本），显示举报ID/时间；FLAGGED 只提示优先复核。③ `operator` 处理 LISTING 举报只见“强制下架”，不显示永久移除；填写结论 1–500 字、原因类别、具体原因 1–1000 字、规则依据 1–500 字、可选逐行文本引用，二次确认后执行；成功刷新权威队列，学生“我的发布”只读可见类型/原因/依据/时间/引用/申诉入口，公开页不可见、既有预约变“已取消（平台处置）”、聊天只读。直调永久移除应 403 `FORBIDDEN`。④ `admin` 永久移除/归档；卖家只读记录提交申诉，反馈受理编号/异步扫描/处置继续生效；重复提交提示已有未决，书目仍不可见。⑤ `operator` 在“申诉复核”查看申诉、处置原因/依据/证据与扫描标记，填写 1–500 字说明驳回；只有“驳回”，直调接受应 403。学生原记录显示“已驳回”及说明，仍生效且可再次申诉。⑥ `admin` 接受新申诉，在确认弹窗选择恢复 `ON_SALE` 或 `FORCE_DELISTED` 并填写说明；422/503（内容安全/卖家封禁等）保留错误码/requestId 并刷新权威状态；成功后处置单已撤销/恢复结果、学生记录/公开书目按结果更新并留审计。⑦ 从举报目标/申诉人摘要进入“账号治理”带入当前状态；`admin` 封禁必填原因/依据/引用并确认，响应后状态 BANNED，关联书目 FORCE_DELISTED、预约取消、会话只读；重复封禁幂等；被封学生仍可只读与提交本人申诉，但发布/留言/预约/处理预约/新举报被拒；解封确认后 ACTIVE，书目不自动恢复；429/503/401 按码处理，Cookie 过期回登录清内存态。⑧ “审计日志”只读分页/加载更多与 targetType 筛选，显示 requestId、actor/action/target/metadata 纯文本摘要，无编辑删除；错误保留 requestId。⑨ 回归认证审核/邀请码/地点/预约设置与 M4A/M3 学生预约/搜索/聊天。**合同限制**：无管理员用户搜索/查询接口，封禁/解封响应不含 `bannedAt`；账号治理从举报目标/申诉人摘要或已知 UUID 进入，状态取自来源摘要/操作响应，封禁时间到审计日志看 `USER_BANNED.createdAt`，未自造接口或伪造状态时间。

**Phase 2 扩展验收要点**：① 菜单出现“总览 / 用户与准入 / 内容与交易 / 风险与治理 / 审计”五组，`operator` 看不到邀请码与账号治理。② 运营总览默认最近 7 天，切 30/90 天写入 `range` 且数字与数据库一致，待办卡可跳认证/举报/申诉筛选页。③ 用户管理可按昵称/脱敏学号/完整 UUID 搜索、按状态与认证筛选、加载更多写入 `pages`；详情不出现认证说明原文、openid、哈希；SUPER_ADMIN 可跳账号治理。④ 书目管理仅按书名搜索，按状态/分类/卖家/日期筛选；详情显示成色说明、实拍图与“仅显示最近 20 条”的处置/预约/举报表，无处置按钮，跳举报与处置/申诉复核。⑤ 预约查询按状态/书目/买家/卖家/创建日期/面交日期筛选；详情显示地点快照、备注、取消/拒绝原因与脱敏学号，无修改/取消入口。⑥ 账号治理可按昵称/脱敏学号/UUID 搜索并设为目标，`?id=` 深链刷新后从服务端恢复摘要；封禁/解封确认与 RBAC 不变。⑦ 审计日志按操作者类型/ID、动作、关键词、日期筛选（URL 可刷新分享）；点“导出 CSV”先弹确认（说明区间/上限/留痕），成功下载 `audit-logs-<from>_<to>.csv` 并提示已记 `AUDIT_LOG_EXPORTED`；>31 天在确认前拦截，>5000 行显示后端错误；导出后可在审计列表看到 `AUDIT_LOG_EXPORTED` 记录。⑧ 认证审核/邀请码/地点列表显示总数与“加载更多”，刷新保留已加载页数。

1. 启动默认后端与 `pnpm dev`，打开 `http://localhost:5173/admin/`。登录页应显示“服务连通性检查”为“服务运行正常”，无联调/演示/M1/M2 文案。账号口令从对接说明读取；不要向聊天或截图外泄。
2. 用 `admin` 登录，浏览器 Network 查看登录请求带 `x-requested-with`、响应 `Set-Cookie` 含 `HttpOnly; SameSite=Strict; Path=/api/v1/admin`；Application/DevTools 中 localStorage/sessionStorage 不应出现管理员 token。刷新页面仍留在后台（`/auth/me` 200）。
3. “认证审核”：默认待审核可能为空（默认 invite 不产生 pending）；切到已通过可见邀请码自动认证记录。通过/驳回表单只在 `PENDING` 记录出现。要有真实待审核记录，用 `manual` driver 临时实例按上述方式验收。
4. “邀请码管理”：SUPER_ADMIN 可见并创建（北京时间过期时间转换 ISO UTC）；创建成功弹窗显示一次性明文，可复制；关闭后列表不再有明文；启停前出现确认弹窗，确认后生效。退出后用 `operator` 登录：菜单无邀请码，直接访问 `#/invite-codes` 显示无权限页且 Network 无请求。
5. “预约地点”：新建/编辑/排序保存后刷新仍生效；列表启停前出现确认弹窗；重名提示来自 `LOCATION_NAME_TAKEN`。无删除接口，不要期待删除按钮。
6. “预约设置”：输入越界或开始时间不晚于结束时间等应报错且不弹确认/不发请求；合法修改后点击保存显示修改前后字段确认，确认后重新读取一致；无修改不弹确认。测试后建议恢复原配置。M4A 学生端预约创建、可约时段与运营配置已真实接入，本页只负责配置预约参数，不承担预约创建页面。
7. 逐个打开治理菜单，确认已是真实页面；学生端造数后验证队列/处置/申诉/封禁/审计流程与新增确认规则（详见上方 M4B 增补、Phase 1 人工验收清单与 `LIVE_M4B=1`）。
8. 点“退出登录”：请求带 CSRF 头、204，回到登录页；刷新或后退不能恢复后台界面。

## 已知限制

- 已用真实 Edge（本地）与 CI 计划的 Chromium 覆盖四条浏览器关键路径；其他页面组合、响应式布局、视觉细节、键盘焦点/读屏体验及真实微信/第三方环境仍需按[运营后台 Phase 1 人工验收清单](../../docs/testing/运营后台-Phase1人工验收清单.md)人工确认；本地通过不代表远端 CI 已运行。Phase 2 新增页面/改造的真实浏览器与 live 代理联调本轮未重跑，验收清单待补。
- 认证审核/邀请码/预约地点已改为服务端 keyset 分页（默认 20/最大 50，显示 `meta.total` 与「加载更多」，URL `pages` 恢复前 N 页）；预约设置为单对象。错误、空态、加载态分别呈现。
- 运营总览为全量实时快照 + 按上海自然日趋势，不缓存、不 mock；因书目无成交时间字段，不提供按日成交趋势。用户/书目/预约详情为只读，不提供编辑、删除、主动处置或预约状态修改；书目详情内处置/预约/举报仅返回最近 20 条并标注。列表/详情/总览不写审计，仅审计导出写 `AUDIT_LOG_EXPORTED`。
- 审计导出为同步 CSV（UTF-8 BOM、CRLF、公式注入中和），`from/to` 必填且 ≤31 自然日、命中 ≤5000 行；超出由后端 422 提示缩小范围，不静默截断；不提供 JSON/XLSX、异步导出或全文搜索。
- Vite 已按路由懒加载页面并按 React vendor 分包；Phase 2 构建最大 JS 约 372 kB（gzip 127 kB），保持 Vite 默认 500 kB 警告阈值且无告警。后续引入页面/依赖需继续守住该阈值，不通过调高阈值掩盖。
- 详情深链边界：用户/书目/预约详情 `?id=` 直接调用服务端详情接口；举报/申诉仍只从当前筛选与已加载页结果定位（不新增按 ID 查询）；账号治理 `?id=` 读取服务端用户摘要，URL 不保留昵称/状态摘要。
- 既有页面仍使用 Ant Design 6 已弃用的 `Alert.message`、`Space.direction`、`maskClosable` 等属性，开发/测试控制台会产生弃用提示（不影响本阶段功能与自动化结果），清理列入后续工程加固。
- 管理员处置单仍无独立列表/详情路由（不在 Phase 2 确认清单），处置单详情通过申诉关联 case、操作响应与书目/用户详情内最近 20 条处置记录展示；不做附件上传/外部链接抓取/大屏报表。
