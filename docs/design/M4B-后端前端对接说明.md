# M4B 后端 → 前端对接说明（举报、处置、申诉与运营治理）

> 状态：**合同冻结（2026-12-23）；合同字段、权限与错误码不变。** 当前进展（2026-12-24 Phase 0 状态勘误）：M4B 举报、处置、申诉与运营治理前后端已完成，自动化与真实代理联调通过，**产品负责人人工验收未完成**；现行能力与验收口径见[运营后台产品基线与信息架构](./运营后台产品基线与信息架构.md)。M4A 预约合同继续有效。
> 依据：PRD v0.3 §6.9/§7/AC-13/19/20/23；技术方案 v0.2 §5.2/§6.7/§6.8/§7.3/§12；M4 实施计划 B1–B4；产品确认 Q2/Q3/Q4。

## 1. 通用约定

- 学生接口 Bearer + 已认证；普通写接口要求 `ACTIVE`；**申诉提交是封禁用户例外**：`BANNED` 且已认证仍可提交本人申诉、查看本人举报/处置/申诉。
- 后台接口 `/api/v1/admin/*` 使用管理员 Cookie，写请求带 `x-requested-with: shuxiang-admin`；`AdminAuthGuard + RolesGuard`。角色：`OPERATOR` 可处理举报、强制下架、查看/处理申诉；`SUPER_ADMIN` 拥有全部并独享永久移除、封禁/解封、接受申诉恢复。
- 成功 `{data, meta?}`；错误 `{error:{code,message,details?,requestId}}`；时间是 ISO UTC；文本 JSON 返回，前端按纯文本渲染，不将外部链接变为可点击 HTML。
- 列表默认 20、最大 50，`cursor` 原样回传，`nextCursor:null` 无更多。M4B 列表均按 `createdAt DESC, id DESC`（审计日志按 BIGSERIAL id DESC）。
- 新限流策略：`reportCreate` 20 次/分/用户、`appealCreate` 10 次/分/用户、`adminGovernanceWrite` 120 次/分/管理员；沿用 RateLimitGuard/TRUST_PROXY_HOPS/429 `RATE_LIMITED`；test 高阈值。
- 业务写入时间以数据库 `clock_timestamp()` 为准；`audit_logs` 只追加。

## 2. 枚举

| 枚举 | 值 |
|---|---|
| `ReasonCode` | `FALSE_INFO` 虚假信息、`PROHIBITED_BOOK` 违禁书刊、`FRAUD` 诈骗、`HARASSMENT` 骚扰、`OTHER` 其他 |
| `ReportTargetType` | `LISTING` / `USER` / `MESSAGE`；`targetId` 为 UUID 字符串或消息 BIGSERIAL 十进制字符串 |
| `ReportStatus` | `OPEN` 待处理 / `IN_REVIEW` 复核中 / `RESOLVED` 已处理 / `DISMISSED` 不成立（前两者为未决） |
| `ScanStatus` | `PENDING` 待扫描 / `PASSED` 通过 / `FLAGGED` 建议人工优先复核（**不改变业务状态、不自动处罚/驳回**） |
| `ContentScanTaskStatus` | `PENDING` / `DONE`（内部表，不直接下发） |
| `EnforcementCaseType` | `FORCE_DELIST` 强制下架 / `PERMANENT_REMOVE` 永久移除 |
| `EnforcementCaseStatus` | `ACTIVE` 生效 / `REVOKED` 已撤销 |
| `RestorationStatus` | `ON_SALE` 恢复在售 / `FORCE_DELISTED` 恢复为运营强制下架（整改复核） |
| `AppealStatus` | `SUBMITTED` 已提交 / `UNDER_REVIEW` 复核中 / `ACCEPTED` 通过 / `REJECTED` 驳回 |

## 3. 举报（学生）

### `POST /api/v1/reports`（Bearer + VERIFIED + ACTIVE；限流 reportCreate）

必须 `Idempotency-Key: <UUID>`（scope `report.create`，24h 重放/冲突）；body 仅：

```json
{ "targetType": "LISTING", "targetId": "目标 UUID 或消息 id 字符串", "reasonCode": "FRAUD", "detail": "可选说明 0–500 字" }
```

- 目标可见性校验：LISTING/USER 为真实 UUID 记录；MESSAGE 为真实 `conversation_entries.id`（十进制）且举报人必须是该消息所属会话的参与者；目标不存在、消息对举报人不可见均统一 404 `REPORT_TARGET_NOT_FOUND`，不泄露私有消息是否存在。UUID 统一小写、消息 id 统一十进制无前导零后再做幂等哈希/未决防重/存储；允许举报自己（如误操作）；运营仅接收真实目标。
- `detail` trim 后 0–500 Unicode 字符；超长 422 `REPORT_DETAIL_TOO_LONG`。
- **不调用同步内容安全**；同一事务写 `reports(status=OPEN, scanStatus=PENDING)` + `content_scan_tasks(targetType='REPORT',targetId=report.id,PENDING)`，立即返回 **201** `{data:ReportView}`。
- 同一用户对同一 `targetType+targetId` 仅允许一条未决举报（OPEN/IN_REVIEW）；无同一幂等键重复提交未决举报 → 409 `REPORT_ALREADY_OPEN`；同一 key 同载荷重放 201；不同载荷 409 `IDEMPOTENCY_KEY_CONFLICT`。
- 不删除/不修改举报原文，不通知被举报人，不在公开/对方接口返回举报内容。

**ReportView（学生本人）**

```json
{
  "id": "举报 UUID", "targetType": "LISTING", "targetId": "目标 UUID",
  "reasonCode": "FRAUD", "detail": "原始说明（仅本人/授权运营可见）",
  "status": "OPEN", "scanStatus": "PENDING",
  "resolutionNote": null, "createdAt": "ISO", "handledAt": null
}
```

错误：400 `VALIDATION_ERROR`/`IDEMPOTENCY_KEY_REQUIRED`/`INVALID_IDEMPOTENCY_KEY`；404 `REPORT_TARGET_NOT_FOUND`；409 `IDEMPOTENCY_KEY_CONFLICT`/`REPORT_ALREADY_OPEN`；422 `REPORT_DETAIL_TOO_LONG`；403 `ACCOUNT_BANNED`/`VERIFICATION_REQUIRED`；429 `RATE_LIMITED`。

### `GET /api/v1/me/reports?cursor=&limit=`（Bearer + VERIFIED；封禁可只读）

仅返回当前用户提交的举报，`{data:{items:ReportView[],nextCursor},meta:{total}}`（total 为本人举报总数）；可选 `status` 查询未在本轮开放，保持简单分页。

## 4. 处置记录与申诉（学生）

**EnforcementCaseView**

```json
{
  "id": "处置单 UUID", "listingId": "书目 UUID", "caseType": "PERMANENT_REMOVE",
  "status": "ACTIVE", "reasonCode": "PROHIBITED_BOOK", "reasonDetail": "具体原因",
  "ruleBasis": "规则依据", "evidenceRefs": ["可选文本引用"], "previousListingStatus": "ON_SALE",
  "createdAt": "ISO", "revokedAt": null, "restorationStatus": null,
  "listing": { "id": "书目 UUID", "title": "书名", "priceCents": 2800, "status": "REMOVED", "coverPlaceholder": "cover_textbook" },
  "latestAppeal": AppealViewOrNull
}
```

- `GET /api/v1/me/enforcement-cases?cursor=&limit=`：仅当前卖家名下的处置单（含已移除，不隐藏），按创建时间倒序。
- `GET /api/v1/me/enforcement-cases/:id`：仅该处置单对应卖家；非本人/不存在统一 404 `ENFORCEMENT_CASE_NOT_FOUND`。封禁用户仍可读。
- `POST /api/v1/enforcement-cases/:id/appeals`（Bearer + VERIFIED；**允许 BANNED**；限流 appealCreate）：body `{ "statement": "1–2000 字申诉说明", "evidenceRefs"?: ["最多10条、每条≤500字"] }`；无 Idempotency-Key 要求，以状态条件防重。
  - 仅该书 seller 可提交，其他用户 404 `ENFORCEMENT_CASE_NOT_FOUND`；仅 case `ACTIVE` 可申诉，已撤销 → 409 `CASE_NOT_APPEALABLE`；已有未决申诉（SUBMITTED/UNDER_REVIEW）→ 409 `APPEAL_ALREADY_PENDING`（不重复建）。
  - 先落库 `appeals(status=SUBMITTED,scanStatus=PENDING)` + `content_scan_tasks(targetType='APPEAL',targetId=appeal.id)` 同事务，**不调用同步内容安全**，原文不删不改，立即 201 `{data:AppealView}`。
  - 申诉期间 case 仍 ACTIVE、listing 仍隐藏；卖家无自行恢复接口。
- `GET /api/v1/me/appeals?cursor=&limit=`：仅当前用户自己的申诉，返回 `AppealView`（含案件/书目摘要），按创建时间倒序。

**AppealView（学生本人/授权运营）**

```json
{
  "id": "申诉 UUID", "caseId": "处置单 UUID", "appellantUserId": "用户 UUID",
  "statement": "原始申诉陈述", "evidenceRefs": [],
  "status": "SUBMITTED", "scanStatus": "PENDING",
  "decisionNote": null, "resultingStatus": null,
  "createdAt": "ISO", "decidedAt": null,
  "case": { "id": "处置单 UUID", "caseType": "PERMANENT_REMOVE", "status": "ACTIVE", "reasonCode": "PROHIBITED_BOOK", "listingId": "书目 UUID" },
  "listing": { "id": "书目 UUID", "title": "书名", "status": "REMOVED", "priceCents": 2800, "coverPlaceholder": "cover_textbook" }
}
```

错误：404 `ENFORCEMENT_CASE_NOT_FOUND`；409 `CASE_NOT_APPEALABLE`/`APPEAL_ALREADY_PENDING`；422 `APPEAL_STATEMENT_INVALID`（trim 后 0 或 >2000） / `EVIDENCE_REFS_INVALID`；429 `RATE_LIMITED`；封禁用户仍允许申诉但其他写接口继续 403 `ACCOUNT_BANNED`。

## 5. 运营后台接口（`/api/v1/admin`）

### 5.1 权限矩阵

| 能力 | OPERATOR | SUPER_ADMIN |
|---|---|---|
| 查看举报/申诉/审计日志 | 允许 | 允许 |
| `POST /reports/:id/resolve` | 允许 | 允许 |
| `POST /listings/:id/force-delist` | 允许 | 允许 |
| `POST /listings/:id/permanently-remove` | 403 `FORBIDDEN` | 允许 |
| `POST /users/:id/ban`、`/unban` | 403 `FORBIDDEN` | 允许 |
| `POST /appeals/:id/decide` decision=REJECTED | 允许 | 允许 |
| `POST /appeals/:id/decide` decision=ACCEPTED | 403 `FORBIDDEN` | 允许 |

所有后台写接口需 CSRF 头、写审计并带 `requestId`；`adminGovernanceWrite` 限流。

### 5.2 运营处置：强制下架 / 永久移除

`POST /admin/listings/:id/force-delist`（OPERATOR/SUPER_ADMIN，actor 不可是空）；`POST /admin/listings/:id/permanently-remove`（仅 SUPER_ADMIN）。**必须 `Idempotency-Key: UUID`**（scope `admin.enforcement`，按管理员 userId+key，24h）。

Body 仅：

```json
{ "reportId": "可选：来自哪条举报的 UUID", "reasonCode": "PROHIBITED_BOOK", "reasonDetail": "具体原因 1–1000 字", "ruleBasis": "规则依据 1–500 字", "evidenceRefs": ["可选文本引用，最多10条，每条1–500字"] }
```

- 同键同载荷重放首次 `201` 响应；同键不同载荷 409 `IDEMPOTENCY_KEY_CONFLICT`；并发同键串行等待再重放。
- 可选 `reportId`（UUID）供运营后台从举报发起处置时传入：事务内先锁该举报并校验目标为同书目且仍为 `OPEN/IN_REVIEW`，已被其他运营处理则 409 `INVALID_STATE_TRANSITION`、不执行任何处置；举报与书目不匹配/不存在 404 `REPORT_TARGET_NOT_FOUND`。重放仍优先返回首次 201，不因举报随后归档而重复处置。ban/unban 不接受 reportId。
- 校验字段：缺/空/超长/未知字段 400 `VALIDATION_ERROR` 或 422 `ENFORCEMENT_FIELDS_INVALID`/`EVIDENCE_REFS_INVALID`（合同具体：字段类型未知由 DTO 400；trim 后空/超长 422 `ENFORCEMENT_FIELDS_INVALID`；evidenceRefs >10/空串/>500 422 `EVIDENCE_REFS_INVALID`）。
- 事务：同键 advisory lock → 幂等重放 → 锁 `listings FOR UPDATE` → 校验状态 → 若有 `PENDING_CONFIRMATION/CONFIRMED` 预约则锁预约（先 listings 后 reservations），置 `CANCELLED,cancelledBy=PLATFORM,cancelReason='平台处置',cancelledAt=dbNow`，**不恢复在售** → 写 `enforcement_cases(ACTIVE, previousListingStatus, createdByAdminId, ...)` → 更新书目 `FORCE_DELISTED` 或 `REMOVED` → 写审计 → 幂等记录同事务。
- 强制下架可用状态：`ON_SALE/RESERVATION_PENDING/RESERVED/DELISTED`；`SOLD` → 409 `LISTING_NOT_ELIGIBLE_FOR_FORCE_DELIST`；已是 `FORCE_DELISTED` → 409 `LISTING_ALREADY_FORCE_DELISTED`（不重复建单）；`REMOVED` → 409 `LISTING_ALREADY_REMOVED`。
- 永久移除：任何非 `REMOVED` 状态可用（含 `SOLD`、`FORCE_DELISTED`、逾期 CONFIRMED 所在列表）；已是 `REMOVED` → 409 `LISTING_ALREADY_REMOVED`，不重复建处置单。已有 ACTIVE case 不阻止升级永久移除（新 case 记录，旧 case 仍保留；如旧 case 是 FORCE_DELIST 可保持或后续人工处理；同一 listing 可有多个历史 case）。
- 成功 `201` 响应：

```json
{
  "data": {
    "id": "处置单 UUID", "listingId": "书目 UUID", "caseType": "PERMANENT_REMOVE", "status": "ACTIVE",
    "reasonCode": "PROHIBITED_BOOK", "reasonDetail": "具体原因", "ruleBasis": "规则依据", "evidenceRefs": [],
    "previousListingStatus": "RESERVATION_PENDING", "createdAt": "ISO", "revokedAt": null, "restorationStatus": null,
    "listing": { "id": "书目 UUID", "title": "书名", "priceCents": 2800, "status": "REMOVED", "coverPlaceholder": "cover_textbook" },
    "latestAppeal": null,
    "cancelledReservationId": "若有被平台取消的预约则 UUID，否则 null"
  }
}
```

- 立即效果：`REMOVED` 公开列表/搜索不出现、详情对非卖家（及公开接口）404；`FORCE_DELISTED` 不出现公开列表/搜索/新预约/发消息；卖家 `/me/listings` 仍含记录及处置状态；既有会话历史与卡片仍可读不可发（既有 SENDABLE 规则）；取消的预约 `cancelledBy=PLATFORM,cancelReason='平台处置'` 不再回售；CONFIRMED 逾期也按平台处置取消，不因逾期被任务回售。
- 错误：400 幂等键/校验；401/403；404 `LISTING_NOT_FOUND`；409 `IDEMPOTENCY_KEY_CONFLICT`/`LISTING_ALREADY_REMOVED`/`LISTING_ALREADY_FORCE_DELISTED`/`LISTING_NOT_ELIGIBLE_FOR_FORCE_DELIST`；422 `ENFORCEMENT_FIELDS_INVALID`/`EVIDENCE_REFS_INVALID`；429。

### 5.3 账号封禁 / 解封（仅 SUPER_ADMIN）

`POST /admin/users/:id/ban` body 同处置字段（reasonCode/reasonDetail/ruleBasis/evidenceRefs?；必须说明/依据/文本引用）。`POST /admin/users/:id/unban` body `{}`（未知字段 400）。

- Ban 同事务：锁用户 → 已是 BANNED 幂等返回 `alreadyBanned:true` 不改书目；否则置 `BANNED,bannedAt=dbNow,bannedReason=reasonDetail`；对该用户名下 `ON_SALE/RESERVATION_PENDING/RESERVED` 书目按 id 排序逐个锁 listings → 锁 active 预约（如有）置平台取消 → 建 `FORCE_DELIST` ACTIVE 处置单（previous status 保存）→ 书目 `FORCE_DELISTED`；写 `USER_BANNED`、各 `LISTING_FORCE_DELISTED` 及被平台取消预约的 `RESERVATION_CANCELLED`（targetType=RESERVATION，含 previousStatus/cancelledBy=PLATFORM/caseId）审计。解封只把用户 `ACTIVE,bannedAt=null,bannedReason=null` 写 `USER_UNBANNED` 审计，**不恢复任何书目/预约**；已 ACTIVE 幂等返回 `alreadyActive:true`。
- 响应 `200`：ban `{data:{user:{id,nickname,status:"BANNED"},alreadyBanned:false,affectedCases:[EnforcementCaseView...],affectedListingIds:[...]}}`；unban `{data:{user:{id,nickname,status:"ACTIVE"},alreadyActive:false,restoredListingIds:[]}}`。
- 封禁用户：既有 `ActiveUserGuard` 继续禁止发布/编辑/预约/发消息/上报已读/新建普通写操作；仍可读书目、我的发布/预约/处置记录、本人举报进度，并可 **POST 申诉**（Auth+Verified，无 Active guard）；申诉提交不因封禁 403。错误：404 `USER_NOT_FOUND`；422 字段同处置；429。

### 5.4 举报队列与处理

- `GET /admin/reports?status=&scanStatus=&cursor=&limit=`：`status` 可选 `OPEN/IN_REVIEW/RESOLVED/DISMISSED`，`scanStatus` 可选 `PENDING/PASSED/FLAGGED`（非法枚举 400）。返回 `{data:{items:AdminReportView[],nextCursor},meta:{total}}`；`FLAGGED` 带 `needsPriorityReview:true`。`AdminReportView` 在学生 ReportView 基础上增加：`reporter:{id,nickname}`、`scanStatus`、`handledByAdminId`、`target` 上下文：LISTING `{type,id,listing:{id,title,status,sellerId}}`；USER `{type,id,user:{id,nickname,status}}`；MESSAGE `{type,id,message:{id,conversationId,actorUserId,kind,body,createdAt}}`（原文只授权运营可见，不删除不改写，不返回 openid）。不返回无关个人隐私。
- `POST /admin/reports/:id/resolve`（OPERATOR/SUPER_ADMIN；写限流）：body 仅 `{status:"RESOLVED"|"DISMISSED",resolutionNote:"1–500字"}`；只允许从 `OPEN/IN_REVIEW` 到终态；终态重复/其他状态 409 `INVALID_STATE_TRANSITION`（`details.latestStatus`）；置 `handledAt=dbNow,handledByAdminId,resolutionNote`；写审计 `REPORT_RESOLVED`/`REPORT_DISMISSED`；不自动删除消息/不自动处罚（处置走 5.2）。成功 `200 {data:AdminReportView}`。

### 5.5 申诉队列与复核

- `GET /admin/appeals?status=&scanStatus=&cursor=&limit=`：`status` 可选枚举，`scanStatus` 可选；返回 `{data:{items:AdminAppealView[],nextCursor},meta:{total}}`。`AdminAppealView` 含 AppealView 全部 + `appellant:{id,nickname,status}` + `case` 完整原因/依据/证据/previous/createdBy/revoked 信息 + `listing.status/title` + `scanStatus` + `needsPriorityReview`（FLAGGED=true）。不返回 openid/无关隐私。
- `POST /admin/appeals/:id/decide`（写限流）：body 仅 `{decision:"REJECTED"|"ACCEPTED",decisionNote:"1–500字",restorationStatus?:"ON_SALE"|"FORCE_DELISTED"}`。
  - `REJECTED`：OPERATOR/SUPER_ADMIN 可；`restorationStatus` 必须缺省/不得提供（传了 400/422）；仅 SUBMITTED/UNDER_REVIEW；事务锁 listings → enforcement_cases → appeals；appeal 置 REJECTED、decisionNote、reviewedByAdminId、decidedAt=dbNow；case 保持 ACTIVE，listing不变；写审计 `APPEAL_REJECTED`；200 AdminAppealView。
  - `ACCEPTED`：**仅 SUPER_ADMIN**，OPERATOR → 403 `FORBIDDEN`；`restorationStatus` 必填 ON_SALE 或 FORCE_DELISTED；仅 SUBMITTED/UNDER_REVIEW 且 case ACTIVE；同事务锁（恢复 ON_SALE 时先锁卖家用户行再锁 listings）→按 id 稳定顺序锁该书目全部 ACTIVE `enforcement_cases`→appeals 并重查；若旧 FORCE_DELIST 单之外还有生效处置（如已被较新的 PERMANENT_REMOVE 覆盖）→ 409 `LISTING_HAS_OTHER_ACTIVE_ENFORCEMENT`，不能借旧单绕过；若覆盖范围内除本申诉外还有 SUBMITTED/UNDER_REVIEW 申诉 → 409 `OTHER_PENDING_APPEALS_EXIST`（details 带 appealId/caseId，不改变状态），运营须先处理旧未决申诉；通过后同一事务撤销该书目全部 ACTIVE 历史处置单，不会留下无法决定的未决申诉。若恢复 ON_SALE：若书目当前 `SOLD` 或存在 `COMPLETED` 预约 → 422 `SOLD_LISTING_CANNOT_RESTORE_ON_SALE`（不改变状态，只能选 FORCE_DELISTED），防止已成交书目重新公开再次成交；否则对书目 title/author/conditionNote 做同步内容安全重检（单次调用 10 秒超时，失败/超时 503 `CONTENT_SECURITY_UNAVAILABLE` 不改变状态；命中风险 `FLAGGED` → 422 `RESTORATION_CONTENT_NOT_COMPLIANT` 不改变状态），且卖家账号必须 ACTIVE（BANNED → 422 `SELLER_BANNED`，可选 FORCE_DELISTED）；listing 置 ON_SALE。若恢复 FORCE_DELISTED：listing 置 FORCE_DELISTED（账号封禁不影响此选项），同时新建一条 ACTIVE `FORCE_DELIST` 整改处置单，卖家整改后可再次对该新单提交申诉，避免需整改状态无申诉入口。同时 appeal 置 ACCEPTED、resultingStatus、decisionNote、reviewedByAdminId、decidedAt；被覆盖 case 全部置 REVOKED、restorationStatus、revokedByAdminId、revokedAt=dbNow；写审计 `APPEAL_ACCEPTED`（metadata 含 appealId/resultingStatus/revokedCaseIds/rectificationCaseId）；200 AdminAppealView（原 case.status=REVOKED）。
  - 申诉已决定/不存在的状态 →409 `INVALID_STATE_TRANSITION` 带最新；非本人申诉的存取 404。封禁不因书目申诉自动解除。

### 5.6 审计日志查询

- `GET /admin/audit-logs?targetType=&cursor=&limit=`（OPERATOR/SUPER_ADMIN 只读）：`targetType` 可选字符串（如 `RESERVATION/LISTING/REPORT/APPEAL/USER/...`），`cursor` 为上一页最后一条审计 id 的十进制字符串（返回更早记录 `id < cursor`），`limit` 默认20最大50。返回 `{data:{items:AuditLogView[],nextCursor},meta:{}}`；`AuditLogView`: `{id:string,actorType,actorId,action,targetType,targetId,metadata,requestId,createdAt}`。非法 cursor/limit 400 `INVALID_CURSOR`/`VALIDATION_ERROR`。没有更新/删除审计接口。

## 6. 异步内容扫描 Worker（内部）

- 举报 `detail`、申诉 `statement` 原文提交时仅落库，不调用同步安全接口；同事务各写一条 `content_scan_tasks(targetType='REPORT'|'APPEAL',targetId=id,status=PENDING,attempts=0,nextAttemptAt=now)`；`UNIQUE(target_type,target_id)` 防重复入队。
- Worker `processDueTasks(now = db/JS injected, batchSize)`：逐条或批量用 `SELECT id FROM content_scan_tasks WHERE status='PENDING' AND next_attempt_at <= now ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED` 领取；按 targetType 读取原文；调用 `ContentSecurityPort.checkText({scene:'report_detail'|'appeal_statement', openid: 提交者 openid, text})`（只读）。成功 `PASSED` 或适配器返回 `{flagged:true}` → `FLAGGED`，更新 report/appeal.scanStatus、task 置 DONE、lastError=null；不改 report.status / appeal.status、不自动处罚/驳回/封禁、不改原文。适配器异常：attempts+1，`nextAttemptAt = now + backoff(attempts)`；backoff 分钟表 `[1,5,15,60,240,360]`，超过 6 次按 360 分钟（上限6小时）；lastError 记录脱敏错误码（不含原文），任务仍 PENDING；业务受理状态不变。
- 开发/生产每 60 秒启动 worker（`setInterval().unref()`）；`NODE_ENV=test` 不启动自动定时器，测试直接调用 `processDueTasks(now)`（可注入时钟）。任务领取使用 `FOR UPDATE SKIP LOCKED`，并发 worker 不会重复处理同一待办。

## 7. 数据模型摘要

- 迁移 `20261223084337_m4b_governance` 新增 `reports`、`content_scan_tasks`、`enforcement_cases`、`appeals` 及枚举/外键/索引；CHECK：报告/处置/申诉文本长度、状态与时间/结果一致、`evidence_refs` 为最多10项 JSON 数组；部分唯一 `reports_one_open_per_reporter_target(reporter_id,target_type,target_id) WHERE status IN('OPEN','IN_REVIEW')`、`appeals_one_pending_per_case(case_id) WHERE status IN('SUBMITTED','UNDER_REVIEW')`；`content_scan_tasks UNIQUE(target_type,target_id)`。不修改 M1–M4A 历史迁移/表结构；`audit_logs` 仍只追加。
- Q3：无文件上传/对象存储；`evidenceRefs` 仅字符串数组（≤10 项、每项≤500 字）。Q4：MESSAGE 举报不删除/修改原 `conversation_entries`，仅授权运营在管理端 JSON 查看原文；前端按文本渲染，不使链接可点击。

## 8. 错误码速查

| HTTP | code | 场景 |
|---|---|---|
| 400 | `VALIDATION_ERROR` / `IDEMPOTENCY_KEY_REQUIRED` / `INVALID_IDEMPOTENCY_KEY` / `INVALID_CURSOR` | 字段/幂等键/游标 |
| 403 | `FORBIDDEN` / `ADMIN_CSRF_HEADER_REQUIRED` / `ACCOUNT_BANNED` / `VERIFICATION_REQUIRED` | RBAC/CSRF/封禁/认证 |
| 404 | `REPORT_TARGET_NOT_FOUND` / `ENFORCEMENT_CASE_NOT_FOUND` / `LISTING_NOT_FOUND` / `USER_NOT_FOUND` / `REPORT_NOT_FOUND` / `APPEAL_NOT_FOUND` / `NOT_FOUND` | 不存在或无权访问（学生跨用户统一404） |
| 409 | `IDEMPOTENCY_KEY_CONFLICT` / `REPORT_ALREADY_OPEN` / `APPEAL_ALREADY_PENDING` / `INVALID_STATE_TRANSITION` / `LISTING_ALREADY_REMOVED` / `LISTING_ALREADY_FORCE_DELISTED` / `LISTING_NOT_ELIGIBLE_FOR_FORCE_DELIST` / `CASE_NOT_APPEALABLE` / `LISTING_HAS_OTHER_ACTIVE_ENFORCEMENT` / `OTHER_PENDING_APPEALS_EXIST` | 幂等冲突/状态/并发/覆盖处置前尚有其他未决申诉 |
| 422 | `REPORT_DETAIL_TOO_LONG` / `APPEAL_STATEMENT_INVALID` / `EVIDENCE_REFS_INVALID` / `ENFORCEMENT_FIELDS_INVALID` / `RESTORATION_CONTENT_NOT_COMPLIANT` / `SELLER_BANNED` / `SOLD_LISTING_CANNOT_RESTORE_ON_SALE` | 业务校验/已成交不可重新在售 |
| 429 | `RATE_LIMITED` | 限流 |
| 503 | `CONTENT_SECURITY_UNAVAILABLE` | 仅同步场景（恢复 ON_SALE 重检）失败；举报/申诉受理绝不因扫描故障 503 |

## 9. 验证记录

- **迁移**：`20261223084337_m4b_governance` 已在已有 M4A 数据库成功应用；仅新增 M4B 表/枚举/外键/索引/CHECK/部分唯一索引，保留 M1–M4A 历史迁移、数据及 M3 `conversation_entries_unread_idx`。复核新增 `20261224015043_m4b_restrict_admin_history`，将治理审计关联的管理员外键从 `SET NULL` 改为 `RESTRICT`，与终态 CHECK 一致，保留历史管理员追溯。
- **最终验证（含复核修复）**：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:e2e`、`pnpm build` 全部通过；后端单元 **12 suites / 59 tests**；真实 PostgreSQL e2e **12 suites / 65 tests**（M4B 5 项场景 + M1–M4A 全部回归）。小程序 lint/typecheck 通过，Vitest **33 个文件 / 222 项通过、3 个 live 文件默认跳过**；运营后台 lint/typecheck/test/build 通过，**23 项通过、3 项 live 默认跳过**；`LIVE_M4B=1` 经真实 Vite 同源代理与 Cookie 全链路通过。
- **e2e 覆盖**：MESSAGE 举报在内容安全故障中仍 201 受理、同键重放/冲突/未决防重、异步 worker 失败 attempts=1→1 分钟、再失败→5 分钟、恢复后 PASSED 不改业务状态/原文、FLAGGED 仅优先标记不自动处置；OPERATOR 强制下架真实并发同键两请求同 201 只建一单，取消 PENDING 预约 PLATFORM 且不回售、公开隐藏；SUPER_ADMIN 永久移除取消逾期 CONFIRMED 不回售、公开详情/搜索不可见、卖家记录/我的发布可见；申诉内容故障仍受理、重复未决 409、跨用户 404、OPERATOR 接受越权 403、驳回维持、重新申诉后 SUPER_ADMIN 恢复 ON_SALE 的内容 FLAGGED/503 fail-closed 与成功恢复、FORCE_DELISTED 第二分支；封禁/解封超级管理员独占、级联下架并取消 PENDING/CONFIRMED、封禁用户只读/可申诉、解封不恢复书目；审计只追加、双角色可查、targetType 过滤与游标分页非法 cursor 400。
- **Docker Compose**：最终镜像重建并健康检查通过（见交付报告）；实际接口与迁移在本地 `book_dev` PostgreSQL 16 验证。当前仍为 fake 微信/内容安全联调环境；M4B 小程序与运营后台前端已完成，自动化与真实代理联调通过，产品负责人人工验收未完成。
- **独立评审加固**：发布/重新上架与申诉恢复 ON_SALE 在事务内先锁卖家用户行校验 ACTIVE（与封禁 user→listings 锁序一致），消除封禁并发漏掉新上架书目的竞态；申诉提交先锁处置单行；内容扫描/恢复重检增加 10 秒调用超时及显式 15 秒事务超时；举报目标 UUID/消息 id 规范化；到期幂等记录用 `deleteMany` 容忍后台清理并发；强制下架升级永久移除后旧单申诉 409，最新永久移除单接受时同事务撤销全部旧 ACTIVE 单；恢复 FORCE_DELISTED 新建 ACTIVE 整改单供整改后再次申诉；adminGovernanceWrite 按管理员 id 独立计数。e2e 增补旧单绕过失败、最新永久移除恢复、FORCE_DELISTED 整改新单再次申诉成功场景。
- **已知风险/边界**：举报/申诉原文不可变，仅本人及授权运营可见；后台 JSON 返回纯文本，前端必须按文本渲染不将链接可点；worker 外部检测调用发生在任务行锁内（单条领取），高并发时可能降低吞吐但不会重复处理；审计仅提供分页查询与 targetType 过滤，无全文检索/导出；发送、书目同步内容检测与原 M1–M4A 语义保持不变。
- **交付前独立复核修复**：已售书目（存在 `COMPLETED` 预约）申诉不得选择 ON_SALE，返回 422 `SOLD_LISTING_CANNOT_RESTORE_ON_SALE`（整改单再次申诉同样拦截），仅可恢复 FORCE_DELISTED 保持隐藏；接受申诉撤销覆盖处置前按 listing→active cases 稳定锁序，若覆盖范围还有其他未决申诉返回 409 `OTHER_PENDING_APPEALS_EXIST`，不再留下无法决定的 SUBMITTED 申诉；提交申诉改为先锁 listing 再锁 case，避免与撤销并发。举报 MESSAGE 仅会话参与者可提交，其他已认证用户与不存在统一 404；列表/处置返回 AdminReportView、学生 latestAppeal.case、APPEAL_ACCEPTED metadata.appealId 对齐契约；平台取消预约补 `RESERVATION_CANCELLED` 审计；管理员队列批量查询消除 N+1；自由文本与证据引用由 service 统一返回 422 业务错误码；强制处置可选 `reportId` 在锁内核对仍为 OPEN/IN_REVIEW 且目标匹配，过期举报不得再执行处置。运营后台修复筛选/刷新与加载更多竞态、提交中锁定结论、过期处置成功后关闭失效弹框；小程序修复跨目标待确认提供去原目标重试/放弃、已受理举报禁止重复提交、401 清举报草稿、清理 README 旧占位说明。
