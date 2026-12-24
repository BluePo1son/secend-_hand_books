# 运营后台 Phase 2 · API 合同（v1.0 · 已冻结）

> 状态：**v1.0 已冻结（2026-12-24）。** 产品负责人回复「全部按建议」，D-1～D-9 全部采用建议方案（见 §13）；本稿为后端与前端实现的合同依据，任何字段、权限、错误码、上限变更须重新确认后升版本。
> 起草日期：2026-12-24（v0.1 草案同日确认冻结）。依据：[运营后台产品基线与信息架构](./运营后台产品基线与信息架构.md) §3.2/§5.2/§7/§9.2、[运营后台诊断评估与改造方案](./运营后台-诊断评估与改造方案.md) Phase 2、[M4B 冻结合同](./M4B-后端前端对接说明.md) 通用约定。
> 执行顺序：合同冻结（已完成）→ 后端实现与真实 PostgreSQL e2e → 前端接入 → 真实 Vite 同源代理联调 → 人工验收（单独记录，不预写通过）。

## 1. 范围与边界

### 1.1 本阶段新增（全部为只读查询，不新增业务写接口）

| # | 能力 | 接口 |
|---|---|---|
| 1 | 运营总览 | `GET /api/v1/admin/overview` |
| 2 | 书目管理（列表 / 详情） | `GET /api/v1/admin/listings`、`GET /api/v1/admin/listings/:id` |
| 3 | 用户管理（列表 / 详情） | `GET /api/v1/admin/users`、`GET /api/v1/admin/users/:id` |
| 4 | 预约查询（列表 / 详情） | `GET /api/v1/admin/reservations`、`GET /api/v1/admin/reservations/:id` |
| 5 | 审计日志扩展筛选 + 只读导出 | `GET /api/v1/admin/audit-logs`（扩展参数）、`GET /api/v1/admin/audit-logs/export` |
| 6 | 旧后台列表分页（P1-11） | `GET /api/v1/admin/verifications`、`GET /api/v1/admin/invite-codes`、`GET /api/v1/admin/locations` 增补 `cursor/limit/nextCursor/total` |

### 1.2 明确不做

- 不新增书目/用户/预约的编辑、删除、状态变更接口；处置、封禁/解封、申诉决定仍走既有治理接口与 RBAC，不提供第二套写入口。
- 不新增会话/消息查询（目标清单不含会话管理），任何新接口不返回会话正文。
- 不新增认证 `statement` 的展示面、不做认证文本脱敏改造（N-4 仍待单独确认；见 §13 D-3）。
- 不新增数据大屏、导出非审计数据、导出书目/用户/预约、订阅或推送。
- 不改变既有 23 条管理路由的请求语义、Cookie/CSRF/RBAC/幂等/事务/审计红线。

### 1.3 只读查询与审计

- `overview`、`listings`、`users`、`reservations` 的列表与详情**不写审计**（只读查询，当前管理端只读列表同样不写）。
- **唯一例外**：审计导出成功时写一条 `AUDIT_LOG_EXPORTED`（见 §7.3）。

## 2. 通用约定（沿用 M4B 与现行实现）

- 前缀 `/api/v1/admin`；鉴权 `AdminAuthGuard + RolesGuard + RateLimitGuard`。Cookie `shuxiang_admin_session`（`HttpOnly`、`SameSite=Strict`、`Path=/api/v1/admin`）；**GET 不要求** `x-requested-with`，写请求才要求，本阶段无新增写接口。
- 权限：本阶段新增全部接口均为 `@Roles(OPERATOR, SUPER_ADMIN)`（显式标注，不依赖无元数据默认放行）；封禁/解封、永久移除、邀请码等既有写权限不变。账号治理页仍仅 `SUPER_ADMIN` 可见，页面内搜索复用 `GET /admin/users`。
- 成功 `{ data, meta? }`；错误 `{ error: { code, message, details?, requestId } }`；时间一律 ISO 8601 UTC 字符串（如 `2026-12-24T08:00:00.000Z`）。
- 列表统一：`data: { items, nextCursor }`，`meta: { total }`（`total` 为同筛选条件下忽略游标的总数）。`limit` 默认 20、最小 1、最大 50；`nextCursor` 原样回传，`null` 表示无更多。
- 排序与游标均为 **keyset**（不使用 offset）；列表在翻页过程中新增数据不会导致重复或漏项；相同排序键以 `id` 兜底。游标为服务端生成的不透明字符串，客户端不得解析或构造；非法游标统一 `400 INVALID_CURSOR`。
- `:id` 路径参数使用 `ParseUUIDPipe({ version: '4' })`，非法 UUID → `400 VALIDATION_ERROR`；记录不存在 → `404` 对应业务码。
- 日期筛选参数统一为 `from`、`to`，格式 `YYYY-MM-DD`，按**上海时区（固定 UTC+8，无夏令时）自然日**计算，**闭区间**：`from` 取当日 `00:00:00+08:00`，`to` 取次日 `00:00:00+08:00`（不含）。格式错误或 `from > to` → `400 VALIDATION_ERROR`。
- 关键词参数 `q` / `keyword`：trim 后 1–40 字符；`%`、`_`、`\` 按字面量转义后做 `ILIKE`，不得作为通配符执行；不做全文检索、不排序权重。
- 所有自由文本字段（标题、说明、原因、备注等）以 JSON 字符串原样下发，前端按纯文本渲染，不转 HTML、不把链接变成可点击。
- 限流（进程内固定窗口，`TRUST_PROXY_HOPS` 语义同现行）：本阶段新增读接口挂 `@RateLimit('adminRead')` = **300 次/分/管理员**；审计导出挂 `@RateLimit('adminAuditExport')` = **10 次/分/管理员**；超限 `429 RATE_LIMITED` + `Retry-After`；`NODE_ENV=test` 使用高阈值，不改变既有策略与账号锁定。
- 缓存：全部实时查询，不做服务端缓存、不落快照表。

## 3. 运营总览

### `GET /api/v1/admin/overview`（OPERATOR / SUPER_ADMIN）

查询参数：

| 参数 | 类型 | 说明 |
|---|---|---|
| `from` / `to` | `YYYY-MM-DD`，可选 | 统计区间，上海自然日闭区间；默认 `to`=今日、`from`=今日往前 6 天（共 7 天）；最大跨度 **90 天**，超出 `422 OVERVIEW_RANGE_TOO_LARGE` |

响应 `data`：

```json
{
  "generatedAt": "2026-12-24T08:00:00.000Z",
  "timezone": "Asia/Shanghai",
  "range": { "from": "2026-12-18", "to": "2026-12-24" },
  "totals": {
    "users": { "total": 100, "active": 98, "banned": 2, "verified": 60, "pendingVerification": 3, "newInRange": 12 },
    "listings": { "total": 200, "onSale": 80, "reservationPending": 4, "reserved": 6, "sold": 40, "delisted": 30, "forceDelisted": 8, "removed": 2, "newInRange": 15 },
    "reservations": { "total": 150, "pendingConfirmation": 5, "confirmed": 7, "completed": 40, "rejected": 20, "cancelled": 60, "expired": 18, "newInRange": 9 },
    "reports": { "open": 6, "inReview": 2, "resolved": 20, "dismissed": 10, "flaggedPending": 2 },
    "appeals": { "submitted": 2, "underReview": 1, "accepted": 3, "rejected": 5 },
    "enforcementCases": { "activeForceDelist": 8, "activePermanentRemove": 2, "revoked": 3 }
  },
  "todos": { "pendingVerifications": 3, "openReports": 8, "flaggedPendingReports": 2, "pendingAppeals": 3 },
  "trend": [
    { "date": "2026-12-18", "newUsers": 1, "newListings": 2, "newReservations": 1, "completedReservations": 1, "newReports": 0, "resolvedReports": 1, "decidedAppeals": 0 }
  ]
}
```

口径定义（合同即定义，前端不得另行推算覆盖）：

| 字段 | 口径 |
|---|---|
| `totals.*`（除 `newInRange`） | **当前时刻**全量快照，不受 `from/to` 影响 |
| `totals.users.total` | 全部学生用户（含 `BANNED`）；`active`=`ACTIVE`；`banned`=`BANNED`；`verified`=`campusVerificationStatus=VERIFIED`；`pendingVerification`=`PENDING` |
| `totals.listings.total` | 全部书目（含 `REMOVED`、`FORCE_DELISTED`）；各状态计数相加 = `total` |
| `totals.reservations.*` | 各 `ReservationStatus` 计数，相加 = `total` |
| `totals.reports.flaggedPending` | `status ∈ {OPEN, IN_REVIEW}` 且 `scanStatus=FLAGGED`（仅提示，不改变业务状态） |
| `totals.enforcementCases` | `EnforcementCase.status=ACTIVE` 按 `caseType` 分组；`revoked` 为 `REVOKED` 总数 |
| `todos.pendingVerifications` | 认证申请 `status=PENDING` |
| `todos.openReports` | 举报未决（`OPEN` + `IN_REVIEW`）；`flaggedPendingReports` 为其中 `FLAGGED` |
| `todos.pendingAppeals` | 申诉未决（`SUBMITTED` + `UNDER_REVIEW`） |
| `newInRange` / `trend.*` | 以对应时间字段落在上海自然日区间内计数：用户 `createdAt`、书目 `createdAt`、预约 `createdAt`；`completedReservations` 按 `status=COMPLETED` 且 `completedAt`；`newReports` 按 `Report.createdAt`；`resolvedReports` 按 `status ∈ {RESOLVED, DISMISSED}` 且 `handledAt`；`decidedAppeals` 按 `status ∈ {ACCEPTED, REJECTED}` 且 `decidedAt` |
| `trend` | 按日期升序，区间内每天一项（无数据补 0），长度 = `from` 到 `to` 的闭区间天数 |
| 成交说明 | 库中 `listings` 无 `soldAt` 字段，因此**不做按日 `sold` 趋势**；「按日成交」以预约 `COMPLETED`（`completedAt`）为准，`listings.sold` 只作当前状态快照 |

错误：`400 VALIDATION_ERROR`（日期格式/`from > to`）、`422 OVERVIEW_RANGE_TOO_LARGE`（跨度 > 90 天）、`403 FORBIDDEN`、`429 RATE_LIMITED`。

## 4. 书目管理（只读）

### 4.1 `GET /api/v1/admin/listings`

查询参数：

| 参数 | 类型 | 说明 |
|---|---|---|
| `q` | string，可选 | 仅匹配书名（复用 `title_search` 小写归一 + 转义 `ILIKE`），不搜卖家昵称 |
| `status` | `ListingStatus`，可选 | `ON_SALE / RESERVATION_PENDING / RESERVED / SOLD / DELISTED / FORCE_DELISTED / REMOVED` |
| `category` | `ListingCategory`，可选 | `TEXTBOOK / EXAM_PREP / LITERATURE / REFERENCE` |
| `sellerId` | UUID v4，可选 | 按卖家过滤 |
| `from` / `to` | `YYYY-MM-DD`，可选 | 按 `createdAt` 上海自然日 |
| `cursor` / `limit` | 通用 | 排序 `createdAt DESC, id DESC` |

响应项（白名单字段）：

```json
{
  "id": "uuid",
  "title": "高等数学（上册）",
  "category": "TEXTBOOK",
  "conditionLevel": "LIKE_NEW_90",
  "originalPriceCents": 6800,
  "priceCents": 2800,
  "status": "ON_SALE",
  "coverSource": "SELLER",
  "coverImageUrl": "/uploads/listings/<sellerId>/<uuid>.jpg",
  "imageCount": 3,
  "seller": { "id": "uuid", "nickname": "林同学", "status": "ACTIVE", "campusVerificationStatus": "VERIFIED" },
  "latestActiveCase": { "id": "uuid", "caseType": "FORCE_DELIST", "createdAt": "2026-12-24T08:00:00.000Z" },
  "activeReservation": { "id": "uuid", "status": "RESERVED", "slotStart": "2026-12-25T02:00:00.000Z" },
  "openReportCount": 1,
  "createdAt": "2026-12-24T08:00:00.000Z",
  "updatedAt": "2026-12-24T08:00:00.000Z",
  "firstPublishedAt": "2026-12-24T08:00:00.000Z"
}
```

- `coverImageUrl`：仅当 `coverSource=SELLER` 且 `coverImageKey` 非空时为 `/uploads/<coverImageKey>`（纯展示路径，不返回磁盘绝对路径），否则 `null`；不得借此返回任意文件路径。
- `imageCount`：`imageKeys` 数组长度（历史数据为 0）。
- `latestActiveCase`：该书目最近一条 `ACTIVE` 处置单摘要，无则 `null`；`activeReservation`：该书目当前非终态预约（`PENDING_CONFIRMATION`/`CONFIRMED`）摘要，无则 `null`；`openReportCount`：`Report` 中 `targetType=LISTING`、`targetId=该书目 id` 且 `status ∈ {OPEN, IN_REVIEW}` 的数量。以上按当前页书目 ID 批量查询，禁止逐行 N+1。

### 4.2 `GET /api/v1/admin/listings/:id`

响应 `data`：在列表字段基础上增加：

| 字段 | 说明 |
|---|---|
| `conditionNote` | 成色说明原文（纯文本） |
| `images` | 实拍图 URL 数组（`imageKeys` 顺序，第一张为封面）；历史数据为 `[]`；`coverImageUrl` 为 `images[0] ?? null` |
| `cases` | 该书目最近 **20** 条处置单（全部状态，`createdAt DESC, id DESC`）：`id, caseType, status, reasonCode, reasonDetail, ruleBasis, evidenceRefs, previousListingStatus, createdByAdminId, createdAt, revokedByAdminId, revokedAt, restorationStatus` |
| `reservations` | 该书目最近 **20** 条预约（`createdAt DESC, id DESC`）：`id, status, buyer{id,nickname}, slotStart, slotEnd, locationNameSnapshot, createdAt, confirmationDeadline, completedAt, cancelledAt, cancelledBy` |
| `reports` | 该书目最近 **20** 条针对它的举报（`createdAt DESC, id DESC`）：`id, reasonCode, status, scanStatus, createdAt, handledAt` |

- 超过 20 条的明细通过举报/申诉既有页面或预约查询按 `listingId` 过滤查看；详情内嵌列表不提供翻页，页面须注明「仅显示最近 20 条」。
- `REMOVED` 书目仍可在管理端查看详情；公开端不可见规则不变。
- 错误：`400 VALIDATION_ERROR`、`404 LISTING_NOT_FOUND`。

## 5. 用户管理（只读）与账号治理检索增强

### 5.1 `GET /api/v1/admin/users`

查询参数：

| 参数 | 类型 | 说明 |
|---|---|---|
| `q` | string，可选 | trim 后 1–40 字符；匹配 `nickname ILIKE` 或 `studentIdMasked ILIKE`（转义后字面量）。**不支持按完整学号检索**：库中仅存 `student_id_hash`（HMAC）与脱敏学号，无法反查完整学号 |
| `id` | UUID v4，可选 | 精确命中单个用户（深链/带入）；与 `q` 同时提供时取交集 |
| `status` | `ACTIVE / BANNED`，可选 | 账号状态 |
| `verification` | `UNVERIFIED / PENDING / VERIFIED / REJECTED`，可选 | 认证状态 |
| `from` / `to` | `YYYY-MM-DD`，可选 | 按 `createdAt` 上海自然日 |
| `cursor` / `limit` | 通用 | 排序 `createdAt DESC, id DESC` |

响应项（白名单字段）：

```json
{
  "id": "uuid",
  "nickname": "林同学",
  "studentIdMasked": "2023****01",
  "status": "ACTIVE",
  "bannedAt": null,
  "bannedReason": null,
  "campusVerificationStatus": "VERIFIED",
  "verifiedAt": "2026-12-24T08:00:00.000Z",
  "createdAt": "2026-12-24T08:00:00.000Z",
  "updatedAt": "2026-12-24T08:00:00.000Z",
  "counts": { "listings": 4, "onSaleListings": 2, "reportsMade": 1, "reportsAgainst": 0, "appealsMade": 0 }
}
```

- `bannedAt`/`bannedReason` 直接取 `users.banned_at`/`users.banned_reason`（解封后为 `null`）；历史封禁/解封记录不在此返回，通过审计日志 `targetType=USER&targetId=<userId>` 查看。
- `counts` 按当前页用户 ID 批量聚合（`groupBy`），禁止逐行 N+1；`reportsAgainst` 为 `Report.targetType=USER` 且 `targetId=用户 id` 的数量。

### 5.2 `GET /api/v1/admin/users/:id`

响应 `data`：在列表字段基础上增加：

| 字段 | 说明 |
|---|---|
| `verification` | 最近一条认证申请摘要：`id, method, status, submittedAt, reviewedAt, decisionReason`；**不含 `statement`**；无申请为 `null` |
| `counts.listingsByStatus` | `{ ON_SALE, RESERVATION_PENDING, RESERVED, SOLD, DELISTED, FORCE_DELISTED, REMOVED }` 计数 |
| `counts.reservationsAsBuyer` / `counts.reservationsAsSeller` | 作为买方/卖方的预约总数 |
| `counts.activeCases` | 该用户作为卖家书目上 `ACTIVE` 处置单数量 |
| `enforcementCases` | 最近 **20** 条涉及该用户（作为卖家）书目的处置单：`id, listingId, listingTitle, caseType, status, reasonCode, createdAt, revokedAt, restorationStatus` |
| `appeals` | 该用户最近 **20** 条发起的申诉：`id, caseId, status, createdAt, decidedAt, resultingStatus` |

- 错误：`400 VALIDATION_ERROR`、`404 USER_NOT_FOUND`。
- 不返回：`openid`、`passwordHash`、`studentIdHash`、`failedLoginAttempts`、`lockedUntil`、`user_sessions` 任何字段、认证原文、邀请码明文/哈希。

### 5.3 账号治理检索增强（前端行为约定，不新增写接口）

- 现有 `#/enforcement`（仅 `SUPER_ADMIN` 可见）新增用户搜索框，调用 `GET /admin/users?q=`；选择结果后 URL 写入 `#/enforcement?id=<userId>`，并调用 `GET /admin/users/:id` 展示昵称、脱敏学号、账号/认证状态、`bannedAt`/`bannedReason`、最近处置/申诉，再执行既有 `POST /admin/users/:id/ban`、`POST /admin/users/:id/unban`（权限、确认弹窗、状态幂等、审计不变）。
- 用户管理页（`#/users`，两角色可见只读）的详情操作区对 `SUPER_ADMIN` 提供「前往账号治理」跳转 `#/enforcement?id=<userId>`；`OPERATOR` 不显示该入口。

## 6. 预约查询（只读）

### 6.1 `GET /api/v1/admin/reservations`

查询参数：

| 参数 | 类型 | 说明 |
|---|---|---|
| `status` | `ReservationStatus`，可选 | `PENDING_CONFIRMATION / CONFIRMED / COMPLETED / REJECTED / CANCELLED / EXPIRED` |
| `listingId` / `buyerId` / `sellerId` | UUID v4，可选 | 精确定位，可组合（AND） |
| `from` / `to` | `YYYY-MM-DD`，可选 | 按预约 `createdAt` 上海自然日 |
| `slotDate` | `YYYY-MM-DD`，可选 | 按面交时段 `slotStart` 所在上海自然日（单日） |
| `cursor` / `limit` | 通用 | 排序 `createdAt DESC, id DESC` |

响应项（白名单字段）：

```json
{
  "id": "uuid",
  "status": "CONFIRMED",
  "slotStart": "2026-12-25T02:00:00.000Z",
  "slotEnd": "2026-12-25T02:30:00.000Z",
  "locationNameSnapshot": "图书馆一楼大厅",
  "confirmationDeadline": "2026-12-24T14:00:00.000Z",
  "respondedAt": "2026-12-24T09:00:00.000Z",
  "completedAt": null,
  "cancelledAt": null,
  "cancelledBy": null,
  "createdAt": "2026-12-24T08:00:00.000Z",
  "buyer": { "id": "uuid", "nickname": "王同学", "status": "ACTIVE" },
  "seller": { "id": "uuid", "nickname": "林同学", "status": "ACTIVE" },
  "listing": { "id": "uuid", "title": "高等数学（上册）", "status": "RESERVED", "priceCents": 2800, "coverSource": "SELLER", "coverImageUrl": "/uploads/listings/<sellerId>/<uuid>.jpg" }
}
```

### 6.2 `GET /api/v1/admin/reservations/:id`

响应 `data`：在列表字段基础上增加：

| 字段 | 说明 |
|---|---|
| `locationId` | 地点 UUID（`locationNameSnapshot` 为下单时快照，两者均返回） |
| `note` | 买方预约留言原文（纯文本） |
| `cancelReason` / `rejectReason` | 取消/拒绝原因原文或 `null` |
| `updatedAt` | 最后更新时间 |
| `buyer.studentIdMasked` / `seller.studentIdMasked` | 脱敏学号（仅详情返回，用于线下核实身份） |

- 不返回会话消息正文、不提供预约状态修改。
- 错误：`400 VALIDATION_ERROR`、`404 RESERVATION_NOT_FOUND`。

## 7. 审计日志扩展与只读导出

### 7.1 `GET /api/v1/admin/audit-logs`（扩展查询参数）

在现有 `targetType`、`cursor`（BIGSERIAL id 十进制字符串，`id < cursor`）、`limit` 基础上增加：

| 参数 | 类型 | 说明 |
|---|---|---|
| `actorType` | `ADMIN / USER / SYSTEM`，可选 | 操作者类型精确匹配 |
| `actorId` | UUID v4，可选 | 操作者 ID 精确匹配（`actorType=ADMIN` 时为管理员 ID） |
| `action` | string，可选 | 动作精确匹配，≤ 64 字符，trim 后非空 |
| `from` / `to` | `YYYY-MM-DD`，可选 | 按 `createdAt` 上海自然日 |
| `keyword` | string，可选 | 1–40 字符；`targetId ILIKE` 或 `action ILIKE` 或 `requestId ILIKE` 或 `metadata::text ILIKE`（转义后字面量） |

- 排序与游标不变（`id DESC`，数字游标 `id < before`）；`meta` 保持 `{}`，**不伪造 `total`**，前端沿用「加载更多」。
- 响应项字段不变：`id, actorType, actorId, action, targetType, targetId, metadata, requestId, createdAt`。
- 索引：必要时为 `(createdAt)`、`(actorId, createdAt)`、`(action, createdAt)` 增补索引（迁移须评估写入开销，合同不强制具体索引）。

### 7.2 `GET /api/v1/admin/audit-logs/export`（只读导出，CSV）

- 权限：`OPERATOR`、`SUPER_ADMIN`；限流 `adminAuditExport` 10 次/分/管理员。
- 查询参数：同 §7.1 的 `targetType / actorType / actorId / action / from / to / keyword`，**不接受 `cursor/limit`**。
- 范围强制：`from`、`to` **必填**（缺任一 → `422 EXPORT_RANGE_REQUIRED`）；跨度 ≤ **31 个自然日**（超出 → `422 EXPORT_RANGE_TOO_LARGE`）；同筛选命中行数 > **5000** → `422 EXPORT_ROW_LIMIT_EXCEEDED`（`details: { limit: 5000 }`），**不静默截断**，提示缩小筛选范围。
- 成功响应：`200`，`Content-Type: text/csv; charset=utf-8`，`Content-Disposition: attachment; filename="audit-logs-<from>_<to>.csv"`，`Cache-Control: no-store`。
- 文件格式：UTF-8 带 BOM（`\uFEFF`），CRLF 换行，RFC 4180 引号转义；表头固定为：
  `id,createdAt,actorType,actorId,action,targetType,targetId,requestId,metadata`
  其中 `metadata` 为单行 JSON 文本（无则空字符串）；`createdAt` 为 ISO UTC。
- **公式注入中和**：任一单元格以 `=`、`+`、`-`、`@`、Tab、CR 开头时前置单引号 `'`；纯文本单元格，不生成可点击链接、不渲染 HTML。
- 导出动作留痕：成功时写审计 `actorType=ADMIN`、`actorId=当前管理员`、`action=AUDIT_LOG_EXPORTED`、`targetType=AUDIT_LOG`、`targetId=null`、`metadata={ from, to, filters:{targetType?,actorType?,actorId?,action?,keyword?}, rowCount }`、`requestId`。审计先于响应提交；写审计失败则不返回文件（`500 INTERNAL_ERROR`）。说明：若导出区间包含导出当刻，该条导出审计可能出现在下一次同区间导出结果中，属预期。
- 不导出任何未在表头列出的字段；不提供其它格式（JSON/XLSX）与异步导出。

## 8. 旧后台列表分页（P1-11 合同）

三个既有列表接口增补分页参数与返回内容；`data.items` 元素结构不变（仅新增 `nextCursor`、`meta.total`，旧调用方可忽略）：

| 接口 | 新增查询参数 | 排序 / 游标 | 响应 |
|---|---|---|---|
| `GET /admin/verifications` | `cursor`、`limit`（`status` 已有） | `submittedAt ASC, id ASC`（最早待审优先）；游标 `{t: submittedAt, i: id}`，下一页取 `(submittedAt, id) > (t, i)` | `{data:{items,nextCursor}, meta:{total}}`；`total` 为同 `status` 筛选总数；取消固定 `take:200` |
| `GET /admin/invite-codes`（SUPER_ADMIN） | `cursor`、`limit` | `createdAt DESC, id DESC`；游标 `{t: createdAt, i: id}` | 同上；`meta.total` 为全部批次总数 |
| `GET /admin/locations` | `cursor`、`limit` | `sortOrder ASC, name ASC, id ASC`；专用游标 `base64url(JSON {v:1,s:sortOrder,n:name,i:id})`，下一页 `(sortOrder, name, id) > (s, n, i)` | 同上；`meta.total` 为地点总数 |

- 非法/伪造游标统一 `400 INVALID_CURSOR`；`limit` 默认 20、最大 50。
- 学生端 `GET /api/v1/catalog/locations` 等学生接口不在本次变更内。

## 9. 权限矩阵（本阶段新增）

| 接口 | OPERATOR | SUPER_ADMIN | 备注 |
|---|---|---|---|
| `GET /admin/overview` | 允许 | 允许 | 只读 |
| `GET /admin/listings`、`/listings/:id` | 允许 | 允许 | 只读；写操作仍走既有治理接口 |
| `GET /admin/users`、`/users/:id` | 允许 | 允许 | 只读；封禁/解封仅 SUPER_ADMIN 既有接口 |
| `GET /admin/reservations`、`/reservations/:id` | 允许 | 允许 | 只读 |
| `GET /admin/audit-logs`（扩展参数） | 允许 | 允许 | 只读 |
| `GET /admin/audit-logs/export` | 允许 | 允许 | 写 `AUDIT_LOG_EXPORTED`；限 10 次/分/管理员 |
| `GET /admin/verifications` / `/locations` 分页 | 允许 | 允许 | 沿用现状 |
| `GET /admin/invite-codes` 分页 | 403 `FORBIDDEN` | 允许 | 沿用类级 `@Roles(SUPER_ADMIN)` |

未登录 → `401`（沿用现有管理员鉴权错误码）；学生 Bearer token 不能访问任何 `/admin/*` 接口（既有行为，e2e 复验）。

## 10. 敏感字段白名单

| 接口 | 允许返回 | 禁止返回（e2e 必须断言响应 JSON 不出现这些键名/值） |
|---|---|---|
| overview | 聚合计数、日期、时间戳 | 任何用户/书目个体字段、openid、token |
| listings 列表/详情 | §4 列出的书目/卖家摘要、图片 URL、处置/预约/举报摘要 | `seller.openid`、`passwordHash`、`studentIdHash`、会话与邀请码字段 |
| users 列表/详情 | §5 列出的昵称、**脱敏学号**、状态、封禁时间与原因、认证摘要（不含 `statement`）、计数、处置/申诉摘要 | `openid`、`passwordHash`、`studentIdHash`、`failedLoginAttempts`、`lockedUntil`、`user_sessions`、`campus_verifications.statement`、`providerRefHash`、`invite_redemptions` |
| reservations 列表/详情 | §6 列出的预约字段、双方摘要（详情含脱敏学号）、书目摘要 | 会话 `conversation_entries.body`/会话列表、`openid` 等账户敏感字段 |
| audit-logs / export | 现有审计字段（纯文本） | 未列入 §7.2 表头的字段；不得拼接管理员密码/会话/token |

统一禁令：任何新接口不得返回 `openid`、`password_hash`、`student_id_hash`、`user_sessions`/`admin_sessions` 字段、`invite_codes.code_hash`、`campus_verifications.provider_ref_hash`、`conversation_entries` 正文、`idempotency_records`、`student_roster_entries`。

## 11. 错误码

| HTTP | code | 场景 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | 参数类型/枚举/日期格式/长度非法、非法 UUID、`from > to`、`q` 空串或超长、导出携带 `cursor`/`limit` |
| 400 | `INVALID_CURSOR` | 列表游标非法/伪造（含旧列表分页） |
| 401 | 沿用既有（`AUTH_REQUIRED` 等） | 未登录/会话失效 |
| 403 | `FORBIDDEN` | 角色无权限（如 OPERATOR 访问邀请码分页） |
| 404 | `LISTING_NOT_FOUND` / `USER_NOT_FOUND` / `RESERVATION_NOT_FOUND` | 详情记录不存在 |
| 422 | `OVERVIEW_RANGE_TOO_LARGE` | overview 区间超过 90 天 |
| 422 | `EXPORT_RANGE_REQUIRED` | 导出缺少 `from` 或 `to` |
| 422 | `EXPORT_RANGE_TOO_LARGE` | 导出区间超过 31 个自然日 |
| 422 | `EXPORT_ROW_LIMIT_EXCEEDED` | 导出命中超过 5000 行（`details.limit=5000`） |
| 429 | `RATE_LIMITED` | 超过 `adminRead` / `adminAuditExport`；带 `Retry-After` |
| 500 | `INTERNAL_ERROR` | 服务端异常（含导出写审计失败） |

## 12. 实现与验证要求

### 12.1 后端

- 新增内容不得修改既有 23 条管理路由的请求/响应语义；`audit-logs` 仅**向后兼容地增加**可选参数；`verifications`/`invite-codes`/`locations` 响应仅新增 `nextCursor` 与 `meta.total`。
- 建议实现位置：新增独立模块承载 overview/listings/users/reservations 查询（审计扩展与导出在 governance 既有控制器上扩展），不要求合同固化目录名。
- 真实 PostgreSQL e2e 至少覆盖：
  1. RBAC：OPERATOR/SUPER_ADMIN 可访问新读接口；未登录 401；学生 Bearer 401/403；OPERATOR 访问 invite-codes 403；既有写接口权限未被放宽。
  2. 分页：跨页无重复无遗漏（含同秒多条数据）、`meta.total` 与筛选一致、非法游标 400、`limit` 边界 1/50/51。
  3. 筛选：各枚举/关键词转义（`%`、`_` 作字面量）、日期上海时区边界（`to` 当日 23:59:59+08 计入、次日 00:00+08 不计入）、组合筛选。
  4. 总览：固定夹具下每个计数/todos/trend 与期望一致；无数据日期补 0；`trend` 长度 = 区间天数；跨度 90 天通过、91 天 422。
  5. 敏感字段：对所有新接口响应 JSON 做键名与特征值扫描（`openid`、`passwordHash`、`studentIdHash`、`statement` 等不得出现），用户详情仅出现脱敏学号。
  6. 详情上限：内嵌 `cases/reservations/reports/enforcementCases/appeals` 各最多 20 条且倒序。
  7. 审计导出：表头、BOM、CRLF、引号转义、公式注入中和（`= + - @` 开头单元格前置 `'`）、区间必填/超 31 天/超 5000 行错误码、`AUDIT_LOG_EXPORTED` 审计记录内容、导出后列表可见性、导出不产生其它写操作。
  8. 限流：注入低阈值验证 `adminRead` 与 `adminAuditExport` 返回 429 `RATE_LIMITED` 与 `Retry-After`。
- 完成后运行 `npx tsc --noEmit -p tsconfig.json`、`npx eslint .`、`npx jest --runInBand`、`npx jest --config ./test/jest-e2e.json --runInBand`。

### 12.2 前端（`frontend/admin`）

- 新增 hash 路由：`#/overview`、`#/listings`、`#/users`、`#/reservations`；菜单按产品基线 §3.3 目标分组：独立入口「运营总览」；「用户与准入」= 用户管理 + 认证审核 + 邀请码管理 + 账号治理；「内容与交易」= 书目管理 + 预约查询 + 预约地点 + 预约设置；「风险与治理」「审计」不变。仍保持 base `/admin/` 与 hash 路由。
- 状态入 URL：筛选、游标/页码、详情 `?id=<uuid>`（沿用 Phase 1 的 `parseHashLocation`/`buildHash`），刷新与分享可还原；`OPERATOR` 不显示邀请码/账号治理菜单，直达受保护路由显示无权限且不发无意义请求。
- 列表统一复用现行请求/竞态/加载/空/错误（含 requestId）组件；详情内嵌列表标注「仅显示最近 20 条」；所有文本纯文本渲染。
- 账号治理页接入用户搜索（§5.3），移除「仅能粘贴 UUID」的断链；审计页增加筛选表单（操作者类型/操作者 ID/动作/日期区间/关键词）与「导出 CSV」按钮（带范围与留痕说明确认，`fetch` 带 Cookie 取 blob，错误按 JSON 解析）。
- 新页面不得使用 mock/静态假数据；接口不可用时展示真实错误态而不是示例指标。
- 组件测试（Testing Library）覆盖：总览渲染与区间切换、各列表筛选/加载更多/URL 还原、用户搜索与带入账号治理、审计筛选与导出确认、无权限角色。真实 Vite 同源代理联调与浏览器冒烟沿用 Phase 1 的 Playwright 设施新增关键路径。

### 12.3 验收边界

- 自动化通过、真实代理联调通过、产品负责人人工验收三者分开记录；本阶段人工验收未完成前，文档状态只能写「自动化与真实代理联调通过，人工验收未完成」。

## 13. 已确认决策（2026-12-24 产品负责人「全部按建议」，v1.0 冻结）

| 编号 | 问题 | 确认结论（原建议方案） | 备选（未采纳） |
|---|---|---|---|
| D-1 | 新增只读查询是否写审计 | 列表/详情/总览**不写**；审计导出写 `AUDIT_LOG_EXPORTED` | 每次查询都写审计（审计量暴增，不推荐） |
| D-2 | 「举报成立后才可处置」与书目管理入口边界 | Phase 2 **不新增主动处置入口**；书目详情只展示 + 跳转既有举报处置/申诉复核；需处置时先有举报记录并按既有流程 | 允许运营从书目详情无举报直接处置（需另行设计规则与产品确认） |
| D-3 | 用户详情是否展示认证 `statement` | **不展示**，仅既有认证审核页可见；保持最小化，N-4 另行确认 | 在用户详情原样展示（涉及隐私风险） |
| D-4 | 审计导出权限、范围与上限 | 两角色均可；`from/to` 必填、跨度 ≤31 自然日、≤5000 行、CSV+BOM、公式注入中和、写导出审计 | 仅 SUPER_ADMIN 可导出；或区间/行数另定阈值 |
| D-5 | 总览默认窗口、粒度与上限 | 默认最近 7 个自然日（含今日，上海时区）、按日趋势、最大 90 天、实时查询不缓存 | 默认 30 天 / 增加周粒度 / 允许更长区间（需评估查询耗时） |
| D-6 | 新增读接口限流 | `adminRead` 300 次/分/管理员；导出 `adminAuditExport` 10 次/分/管理员 | 不加读接口限流，仅限导出 |
| D-7 | 旧列表分页响应形状 | 统一 `{items,nextCursor}` + `meta.total`，保留 `data.items` 兼容；取消固定 200 条 | 保持旧结构另加 `hasMore`（不推荐，前端无法显示总数） |
| D-8 | 用户搜索范围 | 昵称 + 脱敏学号 `ILIKE` + 精确 `id` 过滤；不支持完整学号反查 | 增做完整学号 HMAC 精确匹配（需产品提供学号输入场景与隐私评估） |
| D-9 | 书目搜索范围 | 仅书名（`title_search`） | 书名 + 卖家昵称（需联表与索引评估） |

> 本表随 v1.0 冻结；后续变更须重新确认并升版本。
