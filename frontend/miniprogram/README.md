# 学生端 · 原生微信小程序（M2 前端演示）

当前为可联调的真实后端演示：fake 登录、本机会话恢复、认证拦截/邀请码兑换、四分类真实书目、详情、发布幂等、我的发布（编辑/下架/重新上架）、个人与认证状态，以及登录/认证后的安全深链回跳。M3 搜索/留言与 M4 预约/处置仅做明确标注的静态占位，不请求不存在的业务接口；直达这些页面仍会先经过登录/认证守卫。真实 `wx.login`、真实内容安全与真机域名在 M5 才接入，本工程不会伪造这些能力。

## 打开与预览

1. 在仓库根目录启动后端：`docker compose -f backend/docker-compose.yml up --build -d`，确认 `http://localhost:3000/health/ready` 健康。默认 Compose 使用 fake 微信登录、fake 内容安全、邀请码认证。
2. 用微信开发者工具导入 `frontend/miniprogram`（`miniprogramRoot` 指向内部 `miniprogram/`）。
3. 工程公共配置使用测试号 `touristappid`。本地调试复制 `project.private.config.json.example` 为 `project.private.config.json`（已被忽略），在开发者工具中关闭“校验合法域名”仅用于本机联调。
4. API 基址在 `miniprogram/config.ts`，模拟器默认 `http://127.0.0.1:3000/api/v1`。真机不能访问电脑的 `localhost`，需要局域网地址或 HTTPS 测试域名；本轮不含 AppID、正式 HTTPS 与真机验收。
5. 先看到学生端登录页（包含仅本地可见的演示账号快捷登录），登录后由认证守卫决定进入认证页或首页。底部 Tab 为首页、发布、消息（M3 占位）、我的。

## 本地演示数据（仅开发 seed）

- 快捷登录：`demo-buyer` 陈同学（已认证，可浏览/发布）、`demo-seller` 林同学（已认证，名下 10 条示例书目）、`demo-new` 新同学（初始未认证）。
- 本地演示邀请码：`SHUXIANG-DEMO-2026`。重跑后端 seed 会重置 `demo-new` 为未认证并重算演示邀请码用量；如果之前 smoke/测试已消耗或认证，可换一个全新开发账号或按后端 README 重置开发 seed。
- 开发快捷账号仅当 `API_BASE_URL` 指向本机开发地址时显示；token 仅保存在本机存储键 `shuxiang.session.token`，不会打印或上传到其他位置。
- 公开页仅展示预设头像与本地示意图，无真实照片上传。

## 检查与测试

前置：Node.js 24、pnpm 11（可使用会话 bundled Node/pnpm）。

```bash
cd frontend/miniprogram
pnpm install
pnpm lint
pnpm typecheck
pnpm test
```

- 现有 `package.json` **没有 `build` 脚本**：原生小程序由微信开发者工具 TypeScript 编译插件与 WXML/WXSS 编译器构建，不能在本机没有开发者工具时伪造原生构建结果。Vitest 覆盖纯 TS API、校验、幂等键生命周期、页面控制器（mock `wx`）与本地占位资源完整性。
- 普通 `pnpm test` 会跳过真实后端联调用例。启动后端后可选运行 PowerShell：
  ```powershell
  $env:LIVE_BACKEND='1'
  pnpm exec vitest run tests/live-backend.test.ts
  ```
  它通过同一套 API service 真实登录 `demo-buyer`，验证待确认意图由重建 manager 恢复后仍复用同一 key，并以 **`PUT /listings/:id`** 完成编辑以及下架、重新上架一条本地测试书目，最后保持为 `DELISTED` 留在“我的发布”中（无删除接口），会真实写入本地开发库。

## 页面与接口

| 路由 | 功能 | 真实接口 |
|---|---|---|
| `pages/index/index` | 登录、会话恢复、本地快捷账号 | `POST /auth/wechat-login`、`GET /me`、`POST /auth/logout` |
| `pages/verification/index` | 认证状态/邀请码；`manual`/`fake` driver 时文字说明 | `GET /verification/status`、`POST /verification/invite-codes/redeem`、`POST /verification/submissions` |
| `pages/home/index` | 四分类真实列表、刷新/分页/竞态保护/空错态 | `GET /listings?category=&cursor=&limit=20` |
| `pages/detail/index` | 真实详情、卖家/成色/价格说明、管理入口；登录/认证后返回原安全深链 | `GET /listings/:id` |
| `pages/publish/index` | 发布表单、校验、幂等提交 | `POST /listings` + `Idempotency-Key: <UUID>` |
| `pages/listing-edit/index` | 编辑在售或主动下架书目；后台切回保留未保存输入 | `GET /listings/:id`、`PUT /listings/:id`（后端 PATCH 为同语义别名） |
| `pages/my-listings/index` | 我的发布分页、编辑/下架/重新上架 | `GET /me/listings`、`POST /listings/:id/delist`、`POST /listings/:id/relist` |
| `pages/profile/index` | 个人摘要、认证标识、只读封禁态、退出 | `GET /me`、`POST /auth/logout` |
| `pages/messages/index`、`pages/placeholder/index` | 搜索 M3、消息 M3、预约/申诉等 M4 静态占位 | **不发业务请求**；`onShow` 先经认证守卫（可能需要 `GET /me`） |

### 发布幂等约定

- 每次新发布意图由客户端生成 RFC 4122 UUID v4，放在请求头 `Idempotency-Key`，不放入 body。
- 网络失败/超时或 5xx 结果未知时，按**当前登录用户**把待确认意图持久化到本机存储（`shuxiang.publish.pending.<userId>`），保留同一 key 与原请求内容；重开页面会恢复原表单并提示用同 key 重试；重建 manager 仍读取同一持久化记录。不同账号严格隔离，退出登录或切换账号会清理上一用户的待确认意图。
- 在结果未知时修改内容会被阻止静默复用，需先原样重试或去“我的发布”核对，再显式放弃重试发起新意图。
- 收到明确 2xx/4xx 结果后丢弃 key；下一次发布重新生成。错误按 `error.code` 映射，界面展示 `requestId` 便于排障。
- 自动化覆盖 key 复用/不复用/冲突保护、重建 manager 复用、重开页面恢复及切换账号隔离；真实后端联调验证了持久化恢复、`PUT` 编辑、下架、重上架。微信开发者工具 Network 面板仍建议手动确认请求头。

## 手动验收步骤（微信开发者工具）

自动化只能证明 TS 逻辑与 mock `wx` 行为；以下原生渲染/交互需要你手动确认：

1. **登录与认证**：导入工程、更新编译；点击 `demo-new`（若已认证可先在根目录按后端 README 重跑 seed 或使用“以全新开发账号模拟登录”）。应被拦截到“校内认证”页。输入错误邀请码看到错误提示与参考编号；输入本地演示邀请码后进入首页，默认选中“教材课本”。退出后再次进入登录页。
2. **首页与详情**：依次切换四分类观察选中样式、列表重置、加载态与真实卡片（封面示意图、成色图标+文字、二手价、原价划线/折扣或“原价出让”、卖家头像昵称）。下拉刷新、触底分页、空/错状态。当前 seed 每类不足 20 条，真实环境只有 9 条在售，触底“下一页”与竞态需由自动化或额外造数验证。点卡片进详情，检查“示意图，非实物照片”“原价为卖家填写”“成色为卖家自述”和“已成交 0 本”。
3. **发布**：切到“发布”Tab，故意留空/填错价格看到对应字段报错；填合法信息后提交（Network 查看 `Idempotency-Key` UUID 头与 body 不含 key）。成功后进入新详情，在对应分类顶部与“我的发布”可见。M2 仅 fake 内容安全，违规拦截/503 分支无法真实触发，仅由错误映射单测覆盖。
4. **我的发布**：用 `demo-seller` 或刚发布账号进入“我的”→“我的发布”。在售项可编辑/下架；下架确认后从公开首页消失；已下架可编辑且保存后仍下架，可重新上架并保持同一 id/首次发布时间。编辑 Network 应为 `PUT /api/v1/listings/:id`（标准小程序请求方法，不再兼容强转 PATCH）。
   - 编辑页改书名/价格后不保存，切到后台再返回，未保存内容应保留且不重新覆盖。
   - 发布时若遇弱网/超时，可重开“发布”页确认恢复原填写内容并沿用同一 `Idempotency-Key`；切换账号后不应看到上一账号的待确认内容。
5. **只读与封禁**：本地 seed 无封禁演示账号，封禁只读态由页面控制器单测覆盖；不要为验收改后端数据。
6. **占位与守卫**：点首页搜索、消息 Tab、详情“留言咨询/预约交易”、我的“我的预约/处置记录与申诉”，应只看到“后续开放 · M3/M4”说明，Network 不应出现 `/search`、会话、预约、举报/审计等请求。退出登录后用编译模式直达 `pages/placeholder/index?feature=search` 或消息 Tab，应先被送回登录/认证页。
7. **安全深链**：退出登录后用微信开发者工具编译模式启动 `pages/detail/index?id=<真实书目UUID>`，应先进登录页；用未认证账号登录后进认证页，完成认证后自动回到该详情并消费目标（再次普通登录不会重复回跳）；已认证账号登录后直接回详情。外部/非白名单目标会被丢弃。
8. **认证写入与刷新分离**：弱网下邀请码/人工认证写入成功但 `/me` 刷新失败时，应显示“写入成功”与单独的“登录状态刷新失败/重试刷新登录状态”，点击重试只刷新 `/me`，不会重复提交认证；该分支由页面控制器自动化覆盖，手动弱网可借开发者工具 Network 限速/离线验证。
9. **重启恢复**：关闭并重新编译/在小程序模拟器重新进入，仍有 token 时应自动 `/me` 并按认证状态进入首页或认证页。

## 已知限制与风险

- 编辑已改用后端新增的 `PUT /api/v1/listings/:id` 兼容路由，方法类型为标准 `GET/POST/PUT`，已移除 PATCH 强转；PATCH 仍是后端同语义别名，前端不再使用。
- M3/M4 占位页不做业务请求，但 `onShow` 会经认证守卫校验本机会话/`GET /me`；认证写入后的刷新重试只调用 `/me`。
- 小程序无原生 build 脚本；最终验收必须由你在开发者工具完成编译与界面验收。
- 默认邀请码 driver 不提供人工文字审核 UI 入口（仍可能因旧记录显示原因）；人工文字说明表单仅在 `manual/fake` driver 下显示。无真实图片上传、无 M3/M4 功能。
- 书目与详情等数据一律来自真实 API，本地无假书目；自动化测试夹具仅存在于 tests 中。
- `completedDeals` 在 M2 后端固定为 0 占位，界面按 API 展示，不代表真实成交统计。

## 目录

```text
frontend/miniprogram/
├─ project.config.json / tsconfig.json / package.json
├─ miniprogram/
│  ├─ app.{ts,json,wxss}、config.ts
│  ├─ services/{api-client,api,idempotency,runtime}.ts
│  ├─ state/{session,ui,auth-return}.ts
│  ├─ utils/{format,validation,errors}.ts
│  ├─ assets/{covers,avatars,conditions,tabs}/  # 本地示意图/图标，不含实拍
│  └─ pages/{index,verification,home,detail,publish,listing-edit,my-listings,profile,messages,placeholder}/
└─ tests/                        # Vitest 单测、页面控制器、可选 live 后端用例与资产校验
```
