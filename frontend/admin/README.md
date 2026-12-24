# 运营后台 · 准入配置与治理工作台

仅限本校授权运营人员使用的内部 Web。管理员登录/登出/会话恢复、认证审核、邀请码管理、预约地点与预约设置保持；举报队列/详情与纯文本原文、处置（强制下架/永久移除按角色）、申诉复核（运营人员驳回；超级管理员接受并恢复在售/强制下架）、账号封禁/解封（仅超级管理员）与只读审计日志均接入真实后端。**当前 M4B 运营后台自动化与真实代理联调通过，产品负责人人工验收未完成；**现行页面、权限、业务域目标与 Phase 2 待合同范围统一见[运营后台产品基线与信息架构](../../docs/design/运营后台产品基线与信息架构.md)。

Phase 1 已完成体验与测试加固：菜单按业务域分组并移除里程碑/演示文案；筛选、已加载页数与详情 ID 写入 hash URL；列表/配置请求收敛到统一 hook 与加载/空/错误态，全局 ErrorBoundary 兜底；高危操作补齐二次确认；审计客户端不再伪造 total；路由级懒加载并拆分 React vendor（构建无 chunk 告警）；后端管理员登录增加 IP 级限流；新增 jsdom 组件测试与真实浏览器冒烟并接入 CI。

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

- 所有 fetch 使用相对路径，并始终带 `credentials: 'include'`。管理端不使用 `VITE_API_BASE_URL` 直连跨域后端，避免 Cookie 无法保存/CORS 失败。开发/预览代理目标可用 `ADMIN_PROXY_TARGET` 覆盖（默认 `http://localhost:3000`）；E2E 使用独立 API 端口与 Vite 端口，不复用开发实例。
- 登录后服务端下发 `shuxiang_admin_session` HttpOnly Cookie；前端无法读取也不保存 Cookie/token 到 localStorage/sessionStorage。页面刷新通过 `GET /api/v1/admin/auth/me` 恢复会话；受保护接口 401 时清空内存态并回登录页。
- 所有写请求（包括 `POST /admin/auth/login`、`POST /admin/auth/logout`，以及 PATCH/POST 业务写）统一由客户端添加 `x-requested-with: shuxiang-admin`；与 M2 对接说明和真实后端一致，登录也必须带该头。
- 管理员登录前端校验与后端 DTO 对齐：账号去首尾空白后 1–80 字符、密码原样 1–200 字符；会话过期严格按 `ADMIN_AUTH_INVALID_SESSION` / `ADMIN_AUTH_REQUIRED` 错误码判断，不解析文案。
- 请求统一经 `useLatestResource`（普通列表/单对象）与 `useCursorList`（举报、申诉、审计游标分页）协调：内部继续用请求序号使切换筛选、刷新或写后失效的旧 GET 不能覆盖最新状态；游标列表按 URL 的 `pages` 顺序恢复已加载页并去重。页面统一使用加载/空/错误态，错误保留 `code/requestId`，全局 `AppErrorBoundary` 兜底渲染异常。
- 邀请码明文只在 `POST /admin/invite-codes` 成功响应中出现一次；仅保存在创建结果弹窗的 React 内存态，关闭即清，不落本地存储、不打印日志；列表不会显示或返回明文。
- RBAC 以后端为准：`SUPER_ADMIN` 与 `OPERATOR` 都可审核认证、管理地点/预约配置；邀请码与账号治理菜单、页面只对 `SUPER_ADMIN` 开放，`OPERATOR` 直达 `#/invite-codes` 或 `#/enforcement` 显示无权限页且不发相关请求，真调接口由后端返回 403 `FORBIDDEN`。
- 管理员登录有账号级失败锁定（5 次锁 15 分钟）与后端 IP 级 `adminLogin` 限流（默认 30 次/分钟/IP，429 `RATE_LIMITED` + `Retry-After`）；内存桶单进程生效，真实客户端 IP 依赖 `TRUST_PROXY_HOPS`，校园 NAT 下阈值需结合运行监控评估。

## 路由

Hash 路径后支持 `?query`，保持 `#/` 与 base `/admin/`。URL 只保存枚举筛选、已加载游标页数 `pages`（1–20）与 UUID `id`，不保存举报/申诉原文、昵称、token 等敏感数据；非法枚举回退默认值，非法 UUID 忽略。

- 举报：`#/reports?status=OPEN&scanStatus=ALL&pages=2&id=<uuid>`；申诉：`#/appeals?status=SUBMITTED&scanStatus=ALL&pages=2&id=<uuid>`；审计：`#/audit?targetType=REPORT&pages=2`；认证：`#/verifications?status=PENDING`。
- 加载更多会追加真实下一页并以 `pages` 替换当前历史项，刷新/分享恢复前 N 个游标页；筛选变化重置 `pages=1` 并关闭详情。`pages` 仅是已加载页数，不是后端页码。
- 账号治理：`#/enforcement?id=<uuid>&source=report-user|report-seller|appeal|manual`。昵称/当时状态只在同标签页 `history.state` 中作为摘要提示，不写 URL；刷新同标签可保留，直接分享到新标签或状态变化后只确认 UUID，最新状态以服务端响应/审计为准，待 Phase 2 用户查询接入。
- 举报/申诉 `id` 从当前筛选与已加载的真实列表结果中匹配打开详情；不在当前结果时显示可恢复提示，不伪造详情、不新增按 ID 查询接口。

| Hash 路由 | 页面 | 真实接口 |
|---|---|---|
| `#/login` | 管理员登录 + M1 `/health/ready` 检查 | `POST /api/v1/admin/auth/login`、`GET /health/ready` |
| 全局 | 会话恢复/退出 | `GET /api/v1/admin/auth/me`、`POST /api/v1/admin/auth/logout` |
| `#/verifications` | 认证审核：状态筛选、通过、填写原因驳回 | `GET /api/v1/admin/verifications?status=`、`POST …/:id/approve`、`POST …/:id/reject` |
| `#/invite-codes` | 邀请码创建/列表/启停（仅 SUPER_ADMIN） | `GET/POST /api/v1/admin/invite-codes`、`PATCH …/:id` |
| `#/locations` | 地点列表、新建、编辑、启停、排序 | `GET/POST /api/v1/admin/locations`、`PATCH …/:id` |
| `#/booking` | 预约参数读取/校验/保存 | `GET/PATCH /api/v1/admin/settings/booking` |
| `#/reports` | 举报队列/详情：状态与 scanStatus 筛选、FLAGGED 优先标记、纯文本原文/目标公开摘要、处理结论、按角色强制下架/永久移除并归档 | `GET /api/v1/admin/reports`、`POST …/reports/:id/resolve`、`POST …/listings/:id/force-delist\|permanently-remove`（UUID `Idempotency-Key`） |
| `#/appeals` | 申诉列表/详情与处置依据/证据文本；OPERATOR 驳回，SUPER_ADMIN 接受并恢复；FLAGGED 仅优先复核 | `GET /api/v1/admin/appeals`、`POST …/appeals/:id/decide` |
| `#/enforcement` | 账号治理（仅 SUPER_ADMIN；OPERATOR 直达 403 不发请求）：从举报目标/申诉人摘要或手动 UUID 进入，封禁必填原因/依据/引用，解封二次确认且不恢复书目 | `POST /api/v1/admin/users/:id/ban`、`POST …/users/:id/unban` |
| `#/audit` | 只读审计：targetType/游标分页，显示时间、actor/action、target、requestId、metadata 纯文本摘要；无编辑/删除/导出 | `GET /api/v1/admin/audit-logs?targetType=&cursor=&limit=` |

## 检查与测试

```powershell
cd frontend/admin
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

- Vitest 单元与组件测试（`src/**/*.test.ts|tsx`）覆盖同源 API 客户端/错误码/requestId、契约分页映射（审计无 total、举报/申诉缺 total 报错而非伪造）、表单校验、hash/query/history 状态、角色可见性、请求竞态、ErrorBoundary、加载/空/错误态、AuthProvider 会话失效、登录页、举报/申诉/账号治理/预约设置/邀请码/地点/认证审核交互和高危确认取消/提交。jsdom 测试使用 Testing Library 与受控 API 替身验证 UI 逻辑，不冒充真实联调；普通 `pnpm test` 继续跳过 3 个可选 live 文件。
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

1. 启动默认后端与 `pnpm dev`，打开 `http://localhost:5173/admin/`。登录页应显示“服务连通性检查”为“服务运行正常”，无联调/演示/M1/M2 文案。账号口令从对接说明读取；不要向聊天或截图外泄。
2. 用 `admin` 登录，浏览器 Network 查看登录请求带 `x-requested-with`、响应 `Set-Cookie` 含 `HttpOnly; SameSite=Strict; Path=/api/v1/admin`；Application/DevTools 中 localStorage/sessionStorage 不应出现管理员 token。刷新页面仍留在后台（`/auth/me` 200）。
3. “认证审核”：默认待审核可能为空（默认 invite 不产生 pending）；切到已通过可见邀请码自动认证记录。通过/驳回表单只在 `PENDING` 记录出现。要有真实待审核记录，用 `manual` driver 临时实例按上述方式验收。
4. “邀请码管理”：SUPER_ADMIN 可见并创建（北京时间过期时间转换 ISO UTC）；创建成功弹窗显示一次性明文，可复制；关闭后列表不再有明文；启停前出现确认弹窗，确认后生效。退出后用 `operator` 登录：菜单无邀请码，直接访问 `#/invite-codes` 显示无权限页且 Network 无请求。
5. “预约地点”：新建/编辑/排序保存后刷新仍生效；列表启停前出现确认弹窗；重名提示来自 `LOCATION_NAME_TAKEN`。无删除接口，不要期待删除按钮。
6. “预约设置”：输入越界或开始时间不晚于结束时间等应报错且不弹确认/不发请求；合法修改后点击保存显示修改前后字段确认，确认后重新读取一致；无修改不弹确认。测试后建议恢复原配置。M4A 学生端预约创建、可约时段与运营配置已真实接入，本页只负责配置预约参数，不承担预约创建页面。
7. 逐个打开治理菜单，确认已是真实页面；学生端造数后验证队列/处置/申诉/封禁/审计流程与新增确认规则（详见上方 M4B 增补、Phase 1 人工验收清单与 `LIVE_M4B=1`）。
8. 点“退出登录”：请求带 CSRF 头、204，回到登录页；刷新或后退不能恢复后台界面。

## 已知限制

- 已用真实 Edge（本地）与 CI 计划的 Chromium 覆盖四条浏览器关键路径；其他页面组合、响应式布局、视觉细节、键盘焦点/读屏体验及真实微信/第三方环境仍需按[运营后台 Phase 1 人工验收清单](../../docs/testing/运营后台-Phase1人工验收清单.md)人工确认；本地通过不代表远端 CI 已运行。
- 认证审核列表/邀请码/地点/设置无分页（后端最多返回 200 条/全量）；错误、空态、加载态分别呈现。
- Vite 已按路由懒加载页面并按 React vendor 分包；本地构建最大共享 chunk 约 414 kB，已恢复 Vite 默认 500 kB 警告阈值且无告警。后续引入页面/依赖需继续守住该阈值，不通过调高阈值掩盖。
- 详情深链边界：举报/申诉只从当前筛选与已加载页结果定位；账号治理 URL 只保留 UUID 与来源，不保留昵称/状态摘要，刷新同标签可借 `history.state` 恢复摘要，新标签/分享仅确认 UUID；均不新增后端接口，待 Phase 2 查询合同接入。
- 既有页面仍使用 Ant Design 6 已弃用的 `Alert.message`、`Space.direction`、`maskClosable` 等属性，开发/测试控制台会产生弃用提示（不影响本阶段功能与自动化结果），清理列入后续工程加固。
- 合同未提供管理员用户搜索/查询或管理员处置单独立列表接口：账号治理从举报目标/申诉人摘要或已知 UUID 进入，处置单详情通过申诉关联 case 与操作响应展示；封禁时间需看审计 `USER_BANNED.createdAt`。审计只支持 targetType+游标，无操作者/动作/时间筛选、全文搜索、导出或编辑删除；不做附件上传/外部链接抓取/大屏报表。
