# 学生端 · 原生微信小程序（视觉与账号改版 + M4A 预约交易 + M4B 举报治理）

当前为可联调的真实后端演示：**学号 + 密码登录/注册（学号核验票据 → 设置密码 → 自动登录）、本机会话恢复、待核验降级页、修改昵称头像与修改密码**；视觉已按「纸本学院 · 墨绿书封」改版，字体统一为系统无衬线栈；**发布/编辑旧书必须上传 1–4 张卖家本人实拍图（第一张为封面）**，列表、详情图库、消息与预约统一优先展示卖家实拍首图，历史书目或加载失败时回退按书名匹配的平台真实书封（`components/book-cover` + `utils/book-cover.ts`）；书目已全局移除作者字段。首屏为纸白页头（墨色字标 + 朱砂「藏书」印 + 右侧真实书封扇面）+ 「书巷约定」说明条 + 墨绿胶囊搜索 + 吸顶胶囊分类 + 分类导语，卡片带折扣封标、成色/分类标签、实拍封面与卖家认证徽标（无作者行），列表尾部为墨绿发布引导卡；消息页为墨绿「收件箱」看板 + 「全部/未读」本地筛选 + 统一会话卡（相对时间、纸色书目条、语义状态标签、未读左竖条、骨架加载、返回静默刷新）+ 留言小贴士。业务能力：四分类真实书目、详情、发布幂等、我的发布（编辑/下架/重新上架）、个人中心、登录后的安全深链回跳、书名搜索与本地历史、详情留言、会话列表/总未读 Tab 角标、聊天增量轮询、文字消息幂等发送、已读游标与只读预约卡片。**M4A 已接入真实预约**：详情预约交易入口、服务端可约时段/启用地点、持久化幂等提交、我的预约双视图、接受/拒绝/取消/完成、逾期派生提示、同一会话与真实预约卡片。**M4B 已接入真实治理**：书目/用户/消息举报、我的举报、处置记录只读、申诉与复核结果、封禁只读；运营后台提供举报、处置、申诉、封禁解封与审计查询真实页面。真实 `wx.login`、真实微信内容安全、订阅消息/长连接与正式真机域名不在 M4 范围。

## 打开与预览

1. 在仓库根目录启动后端：`docker compose -f backend/docker-compose.yml up --build -d`，确认 `http://localhost:3000/health/ready` 健康。默认 Compose 使用 fake 微信登录、fake 内容安全、邀请码认证。
2. 用微信开发者工具导入 `frontend/miniprogram`（`miniprogramRoot` 指向内部 `miniprogram/`）。
3. 工程公共配置已使用微信开发者工具生成的**测试号 AppID `wx5bc47fd7ff995cd4`**（写入 `project.config.json`，不再是占位 `touristappid`；与 M2 验收指南一致）。本地调试复制 `project.private.config.json.example` 为 `project.private.config.json`（已被忽略）；若工具没有自动关闭“校验合法域名”，请在“详情 → 本地设置”手动关闭，仅用于本机联调。
4. API 基址在 `miniprogram/config.ts`，模拟器默认 `http://127.0.0.1:3000/api/v1`。真机不能访问电脑的 `localhost`，需要局域网地址或 HTTPS 测试域名；本轮只使用开发者工具测试号，不含正式生产 AppID、真实微信登录、正式 HTTPS 与真机验收。
5. 先看到学生端登录页（学号 + 密码，**不再有演示账号快捷登录，也不展示邀请码**），登录成功直接进入首页；未核验/待核验账号由认证守卫送到「待核验」页。底部 Tab 为首页、发布、消息（真实会话列表）、我的。

## 本地演示数据（仅开发 seed）

- 学号账号（seed 同时写入脱敏在册名册样本 `20230001–20230005、20240001`）：
  - `20230002` / `Shuxiang2026`：陈同学（`demo-buyer` 绑定，已认证，可浏览/发布/预约）。
  - `20230001` / `Shuxiang2026`：林同学（`demo-seller` 绑定，已认证，名下 10 条示例书目）。
  - `20230003`、`20230004`、`20230005`、`20240001`：在册但未注册，可在注册页走通「核验 → 设置密码 → 自动登录」。
  - 默认密码由后端 `SEED_STUDENT_PASSWORD` 覆盖；重跑后端 seed 会重置上述账号的密码与名册样本。
- 旧的 `demo-new`（未认证）与演示邀请码 `SHUXIANG-DEMO-2026` 仅作为 admin/manual 夹具保留，学生端登录/注册页已不提供快捷入口或邀请码兑换。
- `miniprogram/config.ts` 保留 `API_BASE_URL`（默认 `http://127.0.0.1:3000/api/v1`）与由其派生的 `ASSET_BASE_URL`（拼接 `/uploads/...` 实拍图地址），已移除演示模式常量；token 仅保存在本机存储键 `shuxiang.session.token`，不会打印或上传到其他位置。
- M3 seed 为 `demo-buyer` 与 `demo-seller` 的《高等数学（第七版）上册》创建 1 条正式会话和 3 条文字消息：初始卖家对第 3 条买家消息有 1 条未读、买家未读 0。重跑后端 seed 会重置这三条演示消息的已读基线，不删除后来新增的其他消息。
- 公开页展示卖家上传的书籍实拍图与头像（预设或自定义上传）；种子/演示书目由后端补齐占位实拍（`coverSource=SELLER`），客户端优先展示实拍首图，仅在无实拍或图片加载失败时回退平台真实书封；历史无图数据可按后端 README 运行 `listings:backfill-images` 回填。

## 检查与测试

前置：Node.js 24。仓库脚本以 pnpm 11 为准，本机没有 pnpm 时可用 `npx` 执行同等命令。

```bash
cd frontend/miniprogram
pnpm install        # 或 npm install
pnpm lint           # npx eslint .
pnpm typecheck      # npx tsc --noEmit -p tsconfig.json
pnpm test           # npx vitest run
```

最近一次（2026-12-28）验证：`tsc` 通过、`eslint` 通过、Vitest 40 files / 274 tests 通过（另 3 个 live 联调文件默认 skipped，合计 43 files / 277 tests）。

- 现有 `package.json` **没有 `build` 脚本**：原生小程序由微信开发者工具 TypeScript 编译插件与 WXML/WXSS 编译器构建，不能在本机没有开发者工具时伪造原生构建结果。Vitest 覆盖纯 TS API、校验、幂等键生命周期、页面控制器（mock `wx`）与本地占位资源完整性。
- 普通 `pnpm test` 会跳过真实后端联调用例。启动后端后可选运行 PowerShell：
  ```powershell
  $env:LIVE_BACKEND='1'
  pnpm exec vitest run tests/live-backend.test.ts
  ```
  它通过同一套 API service 真实登录 `demo-buyer`，验证待确认意图由重建 manager 恢复后仍复用同一 key，并以 **`PUT /listings/:id`** 完成编辑以及下架、重新上架一条本地测试书目，最后保持为 `DELISTED` 留在“我的发布”中（无删除接口），会真实写入本地开发库。
   ```powershell
   $env:LIVE_M3='1'
   pnpm exec vitest run tests/live-m3.test.ts
   ```
   M3 真实联调会创建两个一次性已认证测试学生、两条 `M3联调分页 ...` 测试书目和一条测试会话；通过同一套 API service 验证真实书名搜索/游标分页、草稿复用、双账号收发、幂等重试同 entry id、未读/已读游标与只读历史，最后把两条测试书目下架，仅留在本地开发库，不进入公开在售目录。可用 `LIVE_M3_API_BASE` 覆盖默认 `http://127.0.0.1:3000/api/v1`，用 `LIVE_INVITE_CODE` 覆盖本地演示邀请码。

## 页面与接口

| 路由 | 功能 | 真实接口 |
|---|---|---|
| `pages/index/index` | 学号+密码登录、本地校验、账号锁定/统一错误提示、会话恢复、注册/忘记密码入口 | `POST /auth/login`、`GET /me`、`POST /auth/logout` |
| `pages/register/index` | 两步注册：① 学号核验（未匹配/已注册/服务不可用分支）② 设置密码、确认密码、昵称、勾选协议并注册，成功后自动登录 | `POST /auth/student-verify`、`POST /auth/register` |
| `pages/verification/index` | 降级人工复核「待核验」状态页：只读状态、复核说明、时间、刷新与退出；`VERIFIED` 直接进入首页或消费深链 | `GET /verification/status`、`GET /me`（不再提供邀请码兑换/文字认证提交） |
| `pages/forgot-password/index` | 忘记密码的人工核验指引与返回登录 | 无（纯说明页） |
| `pages/info/index` | 安全须知/隐私政策/用户协议/账号注销说明（`type=safety\|privacy\|terms\|delete`） | 无 |
| `pages/profile-edit/index` | 修改昵称与预设头像（`avatar_default/avatar_leaf/avatar_sun`） | `PUT /me` |
| `pages/change-password/index` | 校验当前密码后修改密码，成功后其他会话失效 | `POST /auth/change-password` |
| `pages/home/index` | 四分类真实列表、刷新/分页/竞态保护/空错态；顶部搜索入口进真实搜索页 | `GET /listings?category=&cursor=&limit=20` |
| `pages/search/index` | 书名搜索、本地搜索历史/清空二次确认、分页、空错态与重试；不提供热门词 | `GET /search?q=&cursor=&limit=20` |
| `pages/detail/index` | 卖家实拍多图 `swiper` 图库（标注「卖家实拍 · N 张」，点按预览；历史/失败回退平台真实书封并标注「平台示意图 · 非实物照片」）+ 标题价格区（无作者）+ 成色书况 + 含举报的卖家行 + 两行安全提示 + 底部双操作栏；符合条件的买家可留言咨询/预约；登录后返回原安全深链 | `GET /listings/:id`、`POST /listings/:id/conversations` |
| `pages/publish/index` | 发布表单（无作者栏）、书籍实拍图必填 1–4 张（选图上传、上传中遮罩、失败重试、删除、预览）、校验、幂等提交 | `POST /listings` + `Idempotency-Key: <UUID>`、`POST /listings/images` |
| `pages/listing-edit/index` | 编辑在售或主动下架书目；编辑实拍图（增删/替换、至少保留 1 张）；后台切回保留未保存输入 | `GET /listings/:id`、`PUT /listings/:id`、`POST /listings/images` |
| `pages/my-listings/index` | 我的发布分页、编辑/下架/重新上架 | `GET /me/listings`、`POST /listings/:id/delist`、`POST /listings/:id/relist` |
| `pages/profile/index` | 墨绿读者证（头像/昵称/「本校已认证」/脱敏学号/已成交数）、封禁提示、「我的发布」「我的预约」双任务块、记录与帮助/账号分组行（修改资料/修改密码/安全须知/隐私政策/账号注销/退出二次确认） | `GET /me`、`POST /auth/logout` |
| `pages/messages/index` | 真实会话列表、墨绿收件箱看板（未读留言 / 进行中会话 / 动态状态）、「全部/未读」本地筛选、对方/书目摘要（相对时间、语义状态标签、未读左竖条）、未读徽标、骨架加载、分页、下拉刷新、返回静默刷新（保留筛选）、留言小贴士、消息 Tab 总未读角标 | `GET /conversations?cursor=&limit=20`（使用 `meta.totalUnread`） |
| `pages/chat/index` | 历史消息补齐、前台增量轮询、文字发送/重试、已读上报、只读/封禁态、只读预约卡片 | `GET /conversations/:id/entries`、`POST /conversations/:id/messages`、`POST /conversations/:id/read` |
| `pages/booking/index` | 真实预约表单：服务端时段/启用地点、校验、持久化幂等提交 | `GET /config/booking`、`GET /locations`、`POST /listings/:id/reservations` |
| `pages/reservations/index` | 我的预约双视图、待确认置顶与待处理数、操作与逾期/原因 | `GET /me/reservations?role=buyer\|seller`、`POST /reservations/:id/{accept,reject,cancel,complete}` |
| `pages/reservation-detail/index` | 预约详情、按服务端权限操作、同一会话入口 | `GET /reservations/:id`、`POST /reservations/:id/{accept,cancel,reject,complete}` |
| `pages/placeholder/index` | 仅保留旧编译路径/未知功能的兜底说明（M4A/M4B 业务页均已真实接入） | **不发业务请求**；`onShow` 先经认证守卫（可能需要 `GET /me`） |

### 发布实拍图约定（PRD v0.5）

- 发布/编辑页「书籍实拍图」为必填：至少 1 张、最多 4 张，第一张作为封面；支持相册/拍照（`wx.chooseMedia`，回退 `wx.chooseImage`），压缩图由微信侧生成。
- 选图后逐张调用 `POST /listings/images`（`wx.uploadFile`，字段名 `file`，Bearer token），成功返回 `imageKey`（`/uploads/listings/<sellerId>/<uuid>.<ext>`）；失败的缩略图显示「上传失败 / 点击重试」，可删除；上传中页面禁止提交。
- 校验规则：至少 1 张且最多 4 张；提交时只发送已上传成功的 `imageKeys`。后端再校验 1–4 张、归属与存在性（`LISTING_IMAGE_INVALID`）。
- 图片显示地址由 `utils/listing-image.ts` 解析：相对 key 拼 `ASSET_BASE_URL`；卡片/会话/预约优先 `resolveListingCoverWithFallback` 取实拍首图，无实拍或 `binderror` 回退平台真实书封。
- 编辑页 `photo.localPath` 对既有图片使用 imageKey，对新图使用本地临时路径；保存时按当前顺序提交 `imageKeys`，整体替换后端列表。

### 自定义头像约定（PRD v0.6）

- 注册仍只从预设头像（`avatar_default / avatar_leaf / avatar_sun`）中选择；个人资料页（`pages/profile-edit`）新增「上传自定义头像」按钮，展示当前头像预览并支持在自定义与预设之间切换。
- 选图复用 `chooseListingImagePaths(1)`（压缩由微信侧生成），调用 `services/upload.ts` 的 `uploadAvatar(filePath)` → `POST /me/avatar`（`wx.uploadFile`，字段名 `file`，Bearer token），成功返回完整 `PublicUser` 并 `setSessionUser` 立即生效；上传中禁止保存，失败保留原头像并提示，取消选图不上传。
- 后端校验 JPG/PNG/WebP、≤5MB，文件落 `/uploads/avatars/<userId>/<uuid>.<ext>`；限流 `avatarUpload` 10 次/分；`PUT /me` 只在用户选择预设头像时携带 `avatarKey`，仅改昵称不会覆盖已上传头像；伪造上传 key 返回 422 `AVATAR_INVALID`。
- 显示统一由 `utils/format.ts` 的 `getAvatarAsset(avatarKey)` 解析：预设 key 查本地 `AVATAR_ASSETS`，`/uploads/avatars/` 前缀拼 `ASSET_BASE_URL`，未知回退默认头像；新增 `isPresetAvatarKey` / `isUploadedAvatarKey`。个人中心、首页卖家行、详情、会话、预约等既有展示位无需改动即自动支持上传头像；`format.ts` 不引入 `http(s)://` 字面量以保持 `project-integrity` 约束。
- 存量/演示无图书目由后端种子与回填脚本补占位实拍，客户端封面逻辑不变：`coverImage` 非空时直接展示，无实拍或加载失败才回退平台真实书封。

### 发布幂等约定

- 每次新发布意图由客户端生成 RFC 4122 UUID v4，放在请求头 `Idempotency-Key`，不放入 body。
- 网络失败/超时或 5xx 结果未知时，按**当前登录用户**把待确认意图持久化到本机存储（`shuxiang.publish.pending.<userId>`），保留同一 key 与原请求内容；重开页面会恢复原表单并提示用同 key 重试；重建 manager 仍读取同一持久化记录。不同账号严格隔离，退出登录或切换账号会清理上一用户的待确认意图。
- 在结果未知时修改内容会被阻止静默复用，需先原样重试或去“我的发布”核对，再显式放弃重试发起新意图。
- 收到明确 2xx/4xx 结果后丢弃 key；下一次发布重新生成。错误按 `error.code` 映射，界面展示 `requestId` 便于排障。
- 自动化覆盖 key 复用/不复用/冲突保护、重建 manager 复用、重开页面恢复及切换账号隔离；真实后端联调验证了持久化恢复、`PUT` 编辑、下架、重上架。微信开发者工具 Network 面板仍建议手动确认请求头。

### M3 搜索、聊天与未读约定

- **搜索**：输入先做 Unicode NFKC → 去首尾空白 → 连续空白折叠 → `toLocaleLowerCase('en')`（与后端 `title-search.ts` 一致），按 Unicode 码点计数 1–30 字；空/超长本地拦截不发请求。搜索历史保存在本机按用户隔离的 `shuxiang.search.history.<userId>`，规范化去重、最新在前、最多 10 条，含无结果关键词；点击历史置顶、清空前确认。页面始终展示“搜索历史”卡片：为空时显示“暂无搜索历史”并隐藏“清空”，有历史时才显示清空入口。无结果与失败是独立状态；切换关键词重置游标并忽略旧请求；切换登录账号时重置全部临时搜索状态，仅加载新用户的本机历史。搜索成功/失败响应都会校验账号、token/会话代次和页面代次，`onHide/onUnload`、同账号重新登录或切换到新账号后到达的旧成功/失败均被丢弃。结果卡片按规范化关键词高亮原始书名中的前缀/命中/后缀三个安全 `<text>` 节点（大小写不敏感、NFKC 兼容、特殊字符按字面量，不使用正则或 HTML 注入）。
- **发起留言**：仅已认证、未封禁、非卖家且在售详情显示可点击“留言咨询”；`POST /listings/:id/conversations` 返回或复用草稿会话，成功后把 `ConversationView` 放入当前用户的内存缓存供聊天页立即渲染顶部摘要。详情返回 `LISTING_NOT_AVAILABLE/LISTING_NOT_FOUND/CANNOT_CONTACT_OWN_LISTING` 时显示错误并刷新详情/禁用入口。
- **entry 游标**：`entry.id/lastEntryId/lastReadEntryId/nextAfterId` 全程按十进制字符串原样保存/回传，用长度和字典序比较大小，绝不转 `Number`。首次 `afterId=0&limit=100`，`hasMore` 时沿 `nextAfterId` 循环补齐，并防无进展循环。
- **前台轮询与请求守卫**：补齐后每 4 秒用当前已展示最大 entry id 增量轮询；失败后依次约 8s→16s→30s 重试，封顶 30s，并在页面显示可重试提示，成功后恢复 4s；`onHide/onUnload` 停止计时器并递增页面代次，使在途的初始化、轮询、发送与已读响应全部失效；`onShow` 立即补拉。补齐/轮询/发送/已读都会校验 token、当前用户、会话代次和页面代次；旧账号或隐藏/卸载后的迟到成功/失败不会改列表、角标、缓存或触发跳转。被隐藏期间迟到的发送成功被忽略时，保留同一待发意图供回前台后幂等重试或由轮询确认。轮询按 entry id 去重并按十进制 id 排序。
- **气泡与滚动**：每条文字消息带发送者头像（当前用户 `avatarKey` / 对方 `counterpart.avatarKey` 经 `getAvatarAsset`），左右分列头像、气泡与时间。聊天区使用 `scroll-view` + `scroll-into-view` 锚定最新消息，只有用户原本在底部附近（48px 阈值）时才随新消息自动跟随，向上翻历史时不打断；输入区与消息区采用 flex 布局，不再使用固定底部留白。
- **消息发送**：输入不截断原文，本地 trim 后按 Unicode 码点 1–500 字才启用按钮，超过 500 字即时提示并保留草稿；每条新消息生成一个 RFC 4122 UUID `clientMessageId`。发送中禁用按钮防重复；网络失败/超时/5xx（含 503）保留草稿与同一 `clientMessageId`，同内容再次发送标为“重试发送”；结果未知期间改内容会被阻止静默复用，必须恢复原内容或等轮询确认。轮询看到同 `clientMessageId` 的本人条目也会确认并清理待发状态；之后迟到的 POST 超时只按已确认成功收尾，不误报失败。明确 2xx/4xx 后释放该意图，下一条新消息使用新 ID；`CONVERSATION_READ_ONLY` 立即禁用输入但保留历史，`ACCOUNT_BANNED` 立即切到封禁只读态。
- **已读/未读与 Tab 角标**：仅在前台可见、已成功加载、实际展示到条目且非封禁时，对当前已展示最大 entry id 调用 `POST /conversations/:id/read`；同一 id 不重复上报，上报途中若到达更大 entry id 会在本轮继续追报，失败不丢弃历史、下一轮/点击重试再报。封禁用户只读，不推进已读。每次成功 `read` 后立即以带 token/用户/会话代次守卫的 `GET /conversations?limit=1` 读取服务端 `meta.totalUnread` 刷新 Tab 角标（失败静默，不必等 App 或消息页 onShow）。消息 Tab `onShow`/下拉/触底刷新 `/conversations`，角标使用同一聚合值（不把当前页未读相加，>99 显示 `99+`，0 移除）；列表更新前校验 token/用户/页面代次与加载 token，`onHide/onUnload` 使旧加载失效，旧账号迟到响应不能覆盖新账号列表、角标或内存状态。App `onShow` 的角标刷新同样校验 token/用户/会话代次与角标更新代次：无 token 清角标，未认证不请求会话，已认证仅 `GET /conversations?limit=1`，重叠刷新只允许最新一次生效；`onHide` 使在途刷新失效，不新增轮询或定时器。守卫发现账号降级为未认证、会话失效、登录切换或退出时立即清角标与会话缓存。详情页发起留言的迟到响应在页面卸载或账号切换后会被丢弃，不导航也不写入其他账号缓存。
- **旧 token 的 401**：API client 仅在响应为 `AUTH_INVALID_SESSION/AUTH_REQUIRED` 且存储中的当前 token 仍等于该请求实际携带的 token 时才清除登录态并标记本次请求使会话失效；旧账号/旧代次的 401 不会清掉新登录 token，也不会让页面误跳登录。迟到的旧 logout 同样不会移除新 token。当前活跃代次的 401 仍会清会话、角标与缓存并回登录页。
- **只读预约卡片**：`RESERVATION_CARD` 仅以居中只读卡片展示服务端 `cardSnapshot`（时间、地点、备注、状态）；缺失/非法快照显示只读占位，不提供编辑、删除或发送卡片入口。脚注固定为通用说明“本卡片为提交时快照，当前状态以顶部书目状态与我的预约为准，不可编辑或删除”。M4A 的真实卡片由预约创建事务写入，M3 固定样例仅保留为组件单测夹具。

### M4A 预约交易闭环约定

- **真实入口**：详情“预约交易”仅对已认证、未封禁、非卖家且在售可点；卖家/封禁/下架/预约中/已预约/已售等显示禁用原因。未认证沿用详情安全深链，认证后回目标详情，不自动提交。预约页只使用 `GET /config/booking` 的 `slots[].start/end` 与 `GET /locations` 的启用地点，只提交 `{slotStart, locationId, note?}`，不提交/派生 `slotEnd` 或时长；备注 trim 后 0–100 Unicode 字，固定显示合同安全提示；空时段/空地点/错误均有独立状态与重试。
- **预约幂等**：新意图生成 UUID 放 `Idempotency-Key`，按用户在 `shuxiang.reservation.pending.<userId>` 下**按书目分别保存**；书 A 的超时/结果未知只保留 A 的原填写与同一 key，不阻塞同一用户预约书 B；重开同一本书页面/重建 manager 后原样重试复用同 key；明确 2xx/4xx 只清理对应书目；显式放弃只清当前书目；切换账号/退出/当前会话自动 401 失效会清旧用户全部待确认意图。`409 RESERVATION_CONFLICT` 显示“手慢了，该书已被预约”并立即禁用旧表单、刷新详情/时段；若刷新也失败则保留错误与“重新加载”，不会继续提交过期选择。时段、地点、幂等冲突等按 error.code 展示并保留 requestId。
- **我的预约**：`pages/reservations` 提供“我发起的/我收到的”；卖家视图用服务端排序（待确认置顶）及 `meta.pendingCount` 显示待处理数量；加载中/失败时不显示虚假的“0 条待处理”，加载成功后显示服务端计数；“我的”入口也显示卖家待确认数并在加载/失败后重置旧数字。每项展示书目、对方公开摘要、时段/地点/备注、状态更新时间、原因、服务端 `isOverdue` 文案。接受/拒绝/取消/完成只按服务端 `actions` 显示并在控制器二次校验；完成不可逆二次确认；`409 INVALID_STATE_TRANSITION` 刷新最新记录，封禁/401/429/503 按码处理。`isOverdue` 只依服务端，不按本机时间推导、不自动回售；完成后不可取消或再次操作。操作请求进行中禁用下拉刷新；从列表/详情离开页面时清除“处理中”状态，回到页面重新拉取权威状态，迟到的成功/失败不会把按钮永久卡住。**拒绝/取消的原因确认使用页面内自定义弹框**：说明文字普通流式换行完整展示、不截断不内滚，原因用自适应高度输入框并显示字数与超限提示（0–100 Unicode 字，可空）；不再使用原生 `showModal` 的 `editable` 模式。
- **会话与真实卡片**：预约成功原子生成/复用唯一 `conversationId` 与真实 `RESERVATION_CARD`；列表/详情“进入会话”直接使用返回的同一 ID，不新建会话。聊天沿用 M3 轮询/只读组件/顶部书目实时状态/只读输入区；卡片仍为提交时快照，不可编辑/删除/发卡。金额整数分只经 `formatPrice`；时间 ISO 转 Asia/Shanghai；所有预约页面校验 token/用户/页面代次，忽略旧账号或隐藏卸载后的迟到响应，当前有效 401 仍清会话回登录。
- **范围**：M4B 前端举报/处置记录/申诉/封禁只读已真实接入，不再使用静态占位。M4A 预约真实联调运行 `LIVE_M4=1 pnpm exec vitest run tests/live-m4.test.ts`：创建两个一次性认证学生、两条 `M4A联调预约 ...` 测试书，走直接预约/唯一会话与卡片/幂等重放与冲突/接受/完成/完成后拒绝取消/另一本拒绝恢复在售；主流程书目最终 SOLD，拒绝分支恢复 ON_SALE 并保留在本地开发库，不直接改库。

### M4B 举报、处置记录、申诉与封禁只读

- **真实入口**：`pages/detail` 对非本人书目提供“举报该书/举报卖家”（已封禁只读时不显示）；`pages/chat` 顶部“举报对方”及对方 TEXT 消息下“举报此消息”；只使用 `LISTING/USER/MESSAGE` 与真实 targetId，不把举报放到不适用位置。填写原因（虚假信息/违禁书刊/诈骗/骚扰/其他）和 0–500 Unicode 字说明，POST `/reports` 带持久化 UUID `Idempotency-Key`，请求 body 只含 `targetType/targetId/reasonCode/detail`。成功后展示受理编号/异步扫描说明；网络超时/5xx 保留草稿与同键待确认，重试同键；`REPORT_ALREADY_OPEN`/校验类明确 4xx 清理意图并提示；含链接/HTML 的说明只按纯文本保存展示。封禁账号不可提交新举报，仍可查看本人举报进度。
- **举报进度**：`pages/my-reports` 仅调用 `GET /me/reports` 展示本人提交的举报（不返回其他用户或原文）；分页、下拉刷新、空/错/重试；展示 `status`（待处理/复核中/已处理/不成立）、`scanStatus` 及说明（FLAGGED 仅建议运营优先复核，不代表违规/处罚或最终结论）、requestId 可在错误提示中看到。个人页“我的举报”进入。
- **处置记录与申诉**：`pages/my-listings` 中 `FORCE_DELISTED`/`REMOVED` 记录保持只读并长期可见，不能编辑、重新上架或删除；“查看处置与申诉”进入 `pages/enforcement` 自动定位/展示对应处置单。详情只调用 `GET /me/enforcement-cases`、`GET /me/enforcement-cases/:id`：展示处置类型（强制下架/永久移除）、具体原因、原因类别、规则依据、处置时间、只读文本证据引用、当前状态、撤销时间/恢复结果、最新申诉状态/说明/复核结果与扫描标记。文本仅 WXML 插值转义，不使用 rich-text/HTML，不自动打开链接，不上传附件。有效处置单且无未决申诉时可提交 `POST /enforcement-cases/:id/appeals`（说明 1–2000 Unicode 字，证据引用可选每行一条/最多 10 条/每条最多 500 字）；先受理后异步扫描，成功反馈受理编号并保留当前处置生效/书目不恢复；`APPEAL_ALREADY_PENDING`/`CASE_NOT_APPEALABLE` 刷新权威记录并提示；驳回后可再次申诉，同处置单未决唯一。个人页“处置记录与申诉”以及 M4B 占位清理均指向真实页面；`pages/placeholder` 仅保留未知 feature 安全兜底，不再有举报/申诉/处置占位入口。
- **封禁只读**：封禁且已认证账号仍可读首页/搜索/详情/会话历史/本人预约、本人举报进度、本人处置记录，并允许提交本人处置单申诉；不能发布、编辑、上下架、留言、预约、处理预约、发送新举报，页面按钮按服务端状态/角色禁用，后端最终拒绝。个人页与各只读页明确提示解封由运营人工决定，申诉不自动解封/恢复。M4A 既有平台处置取消预约显示“已取消（平台处置）”，书目 FORCE_DELISTED/REMOVED 时详情入口不可用、会话只读；M3 搜索/聊天/未读、M4A 预约/卡片保持不回归。
- **并发守卫**：新增举报/进度/处置页面均按 token、当前用户与页面代次校验，`onHide/onUnload` 后丢弃迟到响应；当前有效 401 清会话回登录，未认证走既有守卫；错误码映射保留 requestId。真实 M4B 联调见 `frontend/admin/README.md` 的 `LIVE_M4B=1`（经 Vite 代理，覆盖学生 raw API 举报/记录/申诉/封禁只读与后台完整治理流程）。

## 手动验收步骤（微信开发者工具）

> **账号口径提示（2026-12-24 起）**：下文中出现的 `demo-buyer` / `demo-seller` 账号，统一改用学号 + 密码在登录页登录：`demo-buyer` → `20230002`，`demo-seller` → `20230001`，默认密码均为 `Shuxiang2026`。登录页已无演示账号按钮；旧邀请码/认证页说明仅对 admin/manual 夹具或异常记录生效。原生视觉验收需按「视觉与账号改版」一节重新走查。

**视觉与账号改版增补手动验收**：① 打开登录页：墨绿品牌区 + 藏书票插画、学号/密码字段（右侧可切换显示/隐藏）、无演示账号与邀请码；不填/格式错时本地校验提示，错误密码显示「学号或密码不正确」，连续 5 次失败显示 429 锁定提示与可读时间。② 点「注册」进入两步注册：输入不在名册的学号应提示未匹配；输入 `20230003` 通过核验进入设置密码页，填写 8–20 位含字母数字密码、昵称（2–12 字）、勾选协议后提交，应自动登录并进入首页；再次用同一学号核验应提示已注册并可跳登录。③ 登录后进入「我的」：墨绿读者证显示头像、柔和无衬线昵称、「本校已认证」描边、脱敏学号（如 `2023****02`）与已成交数；点击卡片外区域无操作，组内「修改资料」可改昵称、选择三选一预设头像或上传自定义头像并保存；「修改密码」校验当前密码与新密码后成功，旧密码不可再登录。④ 首页/搜索/详情：列表卡片、详情与预约优先展示卖家实拍首图（种子/演示书目为后端补齐的占位实拍）；详情展示多图图库并标注「卖家实拍 · N 张」，仅在无实拍或加载失败时回退按书名匹配的平台真实书封并标注「平台示意图 · 非实物照片」；首页吸顶分类条、搜索空态/结果摘要、详情底部双操作栏与两行安全提示按方案渲染，页面无渐变背景。⑤ 安全深链：退出后从 `pages/detail/index?id=<书目UUID>` 进入应跳登录页，登录后回到原详情。⑥ 「忘记密码」为人工核验指引页，不含自助重置表单；「安全须知/隐私政策/账号注销」均可在个人页进入。⑦ 首屏与消息页：首页导航栏为纸白黑字「首页」，页头为墨色字标「书巷」+ 朱砂「藏书」印 + 灰绿说明，右侧为三册真实书封扇面，搜索框右侧为墨绿胶囊「搜索」，搜索框下「书巷约定」三枚说明条，分类为吸顶胶囊（选中墨绿实底），列表标题下有分类导语，卡片带朱砂折扣封标、成色/分类标签、卖家分隔线与「本校已认证」描边徽标（v0.5 起无作者行），全部加载完后列表尾部有墨绿发布引导卡；消息页导航栏为纸白黑字「消息」，页内无重复大标题，顶部为墨绿「收件箱」看板（未读留言 / 进行中会话 / 动态状态，加载中数字为 `—`），下有「全部 / 未读」筛选胶囊（切换只过滤当前已加载会话，「未读」无结果时显示「没有未读留言」与「查看全部会话」），会话卡为暖白细线卡（未读带朱砂左竖条与描边、头像描边圈、书目为纸色内嵌条 + 语义状态标签 + 圆形箭头、时间为相对时间），进入聊天后返回列表不闪骨架、不清空列表、保留筛选与滚动位置，全部加载完后显示「留言小贴士」。

**M4B 增补手动验收**：① 普通认证买家在详情分别举报书目/卖家，在聊天举报对方/对方文字消息；确认原因选择、说明 500 字边界、按钮防抖；成功看到带受理编号与“异步扫描”的反馈，个人页“我的举报”可查状态/结论且无其他用户举报；断开 POST `/reports` 网络时保留说明，重开页面重试请求头 `Idempotency-Key` 不变。② 用测试卖家发布一本测试书，由运营按后台流程强制下架或永久移除；卖家“我的发布”仍能看到该书只读记录，不能编辑/上架/删除，点“查看处置与申诉”看到处置类型、具体原因、规则依据、处置时间、纯文本引用（链接未变可点、无附件上传/富文本）。③ 封禁卖家后：仍可只读看本人处置记录并填写申诉；提交后反馈“已受理、待人工复核、处置继续生效”，个人页/书目仍不恢复；再次申诉应提示已有未决；运营后台驳回后原记录显示结果，再次提交申诉经后台 SUPER_ADMIN 通过并恢复在售/强制下架后，原记录显示撤销/恢复结果/状态。封禁期间尝试发布/留言/预约/处理预约/提交新举报均被阻止，解封仅恢复账号、不自动恢复书目。④ 既有 M4A 预约在平台处置后查看“已取消（平台处置）”、进会话只读、无公开书目链接。原生 WXML/WXSS 视觉与真机触摸仍需按本节人工验收，本机无微信开发者工具未执行原生视觉验收。

**M4A 增补手动验收**：① 买家在非本人 ON_SALE 详情进入预约页，确认只显示服务端返回日期/时段与启用地点；不选时段/地点或备注 101 字时按钮禁用并提示；提交 Network 为 POST `/listings/:id/reservations`，头有 UUID `Idempotency-Key`，body 只有 `slotStart/locationId/note`，无 `slotEnd/durationMinutes`。② 断网/阻断提交后保留表单与待确认提示，重开页面恢复原选择，重试头仍是同一 key；换账号不应恢复上一用户待确认。③ 成功后跳预约详情，书目从首页/搜索消失；卖家“我的”显示待确认数量、消息列表出现同一会话与真实只读预约卡片且未读增加；进入会话应复用同一 conversationId，卖家可发首条文字。④ 卖家“我的预约→我收到的”待确认置顶并显示待处理数；接受→待交易、拒绝/买家或卖家取消→已取消并恢复在售、仅卖家可确认完成→已完成/已售出且按钮全部消失；拒绝/取消有二次确认与可选原因，完成后不可再取消。⑤ 对同一在售书被抢先后提交应显示“手慢了，该书已被预约”并刷新不可预约；逾期提示只信服务端 isOverdue。默认 fake 内容安全无法真实触发违规 503、后台到期任务也无法用本机时钟直接验证，均由自动化/真实后端测试覆盖，不为此改库。**旧 M3 章节中“预约交易/我的预约/真实卡片待 M4”的说明不再适用，以本节为准。**

自动化只能证明 TS 逻辑与 mock `wx` 行为；以下原生渲染/交互需要你手动确认：

1. **登录与认证**：导入工程、更新编译；点击 `demo-new`（若已认证可先在根目录按后端 README 重跑 seed 或使用“以全新开发账号模拟登录”）。应被拦截到“校内认证”页。输入错误邀请码看到错误提示与参考编号；输入本地演示邀请码后进入首页，默认选中“教材课本”。退出后再次进入登录页。
2. **首页与详情**：依次切换四分类观察胶囊选中态、分类导语、列表重置、加载态与真实卡片（封面真实书封 + 左上角折扣封标、成色/分类标签、书名与作者、二手价、原价划线或“原价出让”、卖家头像昵称与认证徽标），全部加载完后列表尾部可见墨绿发布引导卡；首页页头可见「书巷」字标、朱砂「藏书」印、右侧三册书封扇面与「书巷约定」说明条。下拉刷新、触底分页、空/错状态。当前 seed 每类不足 20 条，真实环境只有 9 条在售，触底“下一页”与竞态需由自动化或额外造数验证。点卡片进详情，检查“示意图，非实物照片”“原价为卖家填写”“成色为卖家自述”和“已成交 0 本”。
3. **发布**：切到“发布”Tab，故意留空/填错价格看到对应字段报错；填合法信息后提交（Network 查看 `Idempotency-Key` UUID 头与 body 不含 key）。成功后进入新详情，在对应分类顶部与“我的发布”可见。M2 仅 fake 内容安全，违规拦截/503 分支无法真实触发，仅由错误映射单测覆盖。
4. **我的发布**：用 `demo-seller` 或刚发布账号进入“我的”→“我的发布”。在售项可编辑/下架；下架确认后从公开首页消失；已下架可编辑且保存后仍下架，可重新上架并保持同一 id/首次发布时间。编辑 Network 应为 `PUT /api/v1/listings/:id`（标准小程序请求方法，不再兼容强转 PATCH）。
   - 编辑页改书名/价格后不保存，切到后台再返回，未保存内容应保留且不重新覆盖。
   - 发布时若遇弱网/超时，可重开“发布”页确认恢复原填写内容并沿用同一 `Idempotency-Key`；切换账号后不应看到上一账号的待确认内容。
5. **只读与封禁**：本地 seed 无封禁演示账号，封禁只读态由页面控制器单测覆盖；不要为验收改后端数据。
6. **真实治理入口与守卫**：M4A 预约与 M4B 举报、我的举报、处置记录与申诉均为真实功能；旧编译路径进入兜底占位页时不发业务请求。退出登录后直达需要登录的业务页（消息 Tab、我的举报、处置记录等）应先被送回登录/认证页。
7. **安全深链**：退出登录后用微信开发者工具编译模式启动 `pages/detail/index?id=<真实书目UUID>`，应先进登录页；用未认证账号登录后进认证页，完成认证后自动回到该详情并消费目标（再次普通登录不会重复回跳）；已认证账号登录后直接回详情。外部/非白名单目标会被丢弃。
8. **认证写入与刷新分离**：弱网下邀请码/人工认证写入成功但 `/me` 刷新失败时，应显示“写入成功”与单独的“登录状态刷新失败/重试刷新登录状态”，点击重试只刷新 `/me`，不会重复提交认证；该分支由页面控制器自动化覆盖，手动弱网可借开发者工具 Network 限速/离线验证。
9. **重启恢复**：关闭并重新编译/在小程序模拟器重新进入，仍有 token 时应自动 `/me` 并按认证状态进入首页或认证页。
10. **书名搜索与历史**：首页点搜索进入真实搜索页。用 `demo-buyer` 搜索 `线性代数`（含全角/首尾空格也应正常），Network 应为 `GET /api/v1/search?q=...&limit=20`；结果只显示在售且书名匹配的卡片。搜作者名（如 `同济大学数学系`）应无结果并显示专用空态“没有找到相关书籍”，不是请求失败。搜索历史最新在前，点击旧词重新搜索并置顶，超过 10 条只保留最近 10 条，“清空”先弹确认，取消不清。退出换 `demo-seller` 不应看到买家的历史。关闭开发者工具“校验合法域名”仅用于本地。
11. **详情留言 → 聊天（双账号）**：
   - `demo-buyer` 打开 `demo-seller` 的在售书详情，底部“留言咨询”为真实可点击样式（自己发布的书、已下架/已售/封禁账号不显示该入口）。点击进入聊天，Network 先 `POST /api/v1/listings/:id/conversations` 再 `GET .../entries?afterId=0&limit=100`；顶部显示卖家、书目摘要、价格与实时状态。
   - 发一条文字消息，Network `POST .../messages` body 含 trim 后 `body` 与 UUID `clientMessageId`；成功后消息只在气泡出现一次、草稿清空、显示发送时间，后台会自动 `POST .../read`。刷新/退出重进应加载历史，不重复旧消息。
   - 保持聊天页前台，用另一开发者工具窗口或 curl 以 `demo-seller` 回复同一会话（或切换演示账号模拟买卖双方；注意同一工具一次只能登录一个账号），最迟约 4 秒内买家页自动出现新消息并上报已读；切后台/隐藏页面后 Network 不再持续轮询，再切回立刻补拉。
   - 断网或 DevTools 阻断 `POST .../messages` 发送：草稿保留并出现错误/“重试发送”。恢复网络后不改内容再点发送，应复用同一 `clientMessageId` 且只落库一条；若在结果未知时改动内容，发送按钮禁用并提示恢复原文/等待同步。重试成功后按钮回到普通“发送”，下一条新消息使用不同 UUID。
   - 用该书卖家 `demo-seller` 登录，在“我的”→“我的发布”下架该书（此时买家 `demo-buyer` 保持在该聊天页前台观察轮询）。下架后买家聊天页顶部状态应更新为已下架并禁用输入、提示“该书已不在售，无法继续发送消息”，历史仍可读、可查看未下架书目详情；若是被移除(REMOVED)状态则不提供详情跳转（仅真实数据出现时）。买家账号不能下架卖家名下的书。
12. **消息列表与未读角标**：用 `demo-seller` 打开“消息”Tab，应看到与陈同学的《高等数学（第七版）上册》正式会话、最新预览与时间。该会话未读至少为 `1`（种子基线：第 3 条演示买家消息）；如果你在第 11 步又用买家给《高等数学》发过消息，该会话未读为 `1 + 新发买家消息数`；如果发的是其他书，种子会话仍为 `1`，另有一条新会话未读。Tab 角标始终等于全部正式会话总未读（来自 `GET /conversations` 的 `meta.totalUnread`）。点进去读完返回，对应未读与角标应减少/消失，下拉可刷新。空列表时显示“还没有留言，去首页看看书吧”并移除角标（本地只有演示会话，可用新认证账号查看空态或自动化覆盖）。99+ 与移除角标由自动化覆盖。M4A 可通过真实预约生成预约卡片并验证只读显示；不要为此直接改数据库。

## 已知限制与风险

- 编辑已改用后端新增的 `PUT /api/v1/listings/:id` 兼容路由，方法类型为标准 `GET/POST/PUT`，已移除 PATCH 强转；PATCH 仍是后端同语义别名，前端不再使用。
- 兜底占位页不做业务请求，但 `onShow` 会经认证守卫校验本机会话/`GET /me`；认证写入后的刷新重试只调用 `/me`。
- 小程序无原生 build 脚本；最终验收必须由你在开发者工具完成编译与界面验收（本轮自动化只覆盖 TS 逻辑与 mock `wx`，原生 WXML/WXSS 视觉待人工走查）。
- 账号侧未实现：微信绑定与自助找回密码（忘记密码为人工核验指引）、学校官方核验接口实时对接（当前为后端加密名册导入）、账号共享风控。图片侧已实现卖家实拍上传、自定义头像与存量书目占位实拍（PRD v0.5/v0.6），未实现图片内容安全审核、自动压缩/裁剪、违规图片下架及对象存储迁移。真实书封当前取自公开图书封面并内置为本地静态资源，正式上线前需替换为自有授权素材。M4A 预约与 M4B 举报/处置/申诉/封禁只读页面均已接入真实接口，运营后台能力见 `frontend/admin/README.md`。
- M3 为前台短轮询，无长连接/订阅消息/离线推送；App 隐藏或退出聊天页不再轮询，回前台补拉。发送意图仅保存在当前页面内存，页面关闭后的离线重发不在 M3 范围；草稿在网络/5xx/503 失败时保留于页面。真实内容安全 fail-closed 503 分支默认 fake driver 无法触发，由错误映射/页面控制器的超时与 5xx 重试测试覆盖。
- 后端不提供搜索历史接口、热门词、消息撤回/删除/已读回执；前端不伪造这些能力。真实预约卡片自 M4A 起由预约事务写入。
- 书目与详情等数据一律来自真实 API，本地无假书目；自动化测试夹具仅存在于 tests 中。
- `completedDeals` 自 M4A 起由后端按该卖家 `COMPLETED` 预约实时统计，界面只展示服务端返回值。

## 目录

```text
frontend/miniprogram/
├─ project.config.json / tsconfig.json / package.json
├─ miniprogram/
│  ├─ app.{ts,json,wxss}、config.ts
│  ├─ services/{api-client,api,idempotency,reservation-idempotency,runtime}.ts
│  ├─ components/book-cover/            # 书封组件：优先展示按书名匹配的真实书封，失败时回退 CSS 藏书票兜底样式（card/thumb/detail）
│  ├─ state/{session,ui,auth-return,conversation-cache,message-badge}.ts
│  ├─ utils/{book-cover,format,validation,errors,search,message,chat,tab-badge,reservation}.ts
│  ├─ assets/{covers,avatars,conditions,tabs}/  # 本地示意图/图标，不含实拍
│  └─ pages/{index,register,verification,forgot-password,info,home,search,detail,chat,publish,listing-edit,my-listings,profile,profile-edit,change-password,messages,booking,reservations,reservation-detail,report,my-reports,enforcement,placeholder}/
└─ tests/                        # Vitest 单测、页面控制器、可选 live 后端用例与资产校验
```
