# frontend · 书巷前端应用

> 当前状态：**M2/M3 已验收，学生端 M4A 预约交易已通过人工验收；下一步 M4B 治理**。学生端原生微信小程序已接入 M3 搜索、留言会话、未读与只读卡片，以及 M4A 真实预约表单、我的预约状态机、真实预约卡片；运营后台仍使用 M2 管理接口，M4B 举报/处置/申诉/后台治理待实施。全部为本机开发联调环境（fake 微信登录、fake 内容安全、邀请码认证），不代表生产可用。

## 子应用

| 目录 | 说明 | 技术 |
|---|---|---|
| [`miniprogram/`](./miniprogram/README.md) | 学生端微信小程序 | 微信原生 + TypeScript + WXML/WXSS + Vitest |
| [`admin/`](./admin/README.md) | 内部运营后台 | React 19 + Vite 7 + TypeScript + Ant Design 6 + Vitest |

## 已完成的前端演示范围

- 学生端：fake 登录、本机会话恢复、认证拦截与邀请码兑换（人工/模拟适配器时支持文字说明）、登录/认证后的安全深链回跳、四分类真实书目、卡片与分页/空错态、详情、发布（按用户持久化的 UUID `Idempotency-Key`）、我的发布、`PUT` 编辑、下架、重新上架、个人与认证状态。
- 运营后台：管理员登录/登出/会话恢复、同源代理与 HttpOnly Cookie、认证审核通过/驳回、邀请码创建/列表/启停（仅 `SUPER_ADMIN`）、地点管理、预约设置、M4B 治理静态占位（审计/举报/申诉/处置等尚未开放）。
- 学生端 M3：真实书名搜索（规范化、按用户隔离的本机历史、分页、空错态）、详情“留言咨询”入口与草稿复用、消息 Tab 真实会话列表与 `meta.totalUnread` 角标、聊天历史补齐/前台增量轮询/失败退避、Unicode 字数与幂等 `clientMessageId` 发送/重试、已读游标单调上报、封禁/已下架只读态、服务端 `RESERVATION_CARD` 只读卡片展示。M3 不含搜索历史服务端接口、长连接/订阅消息、真实预约卡片写入、消息撤回/删除/已读回执。
- M3 前端并发与会话守卫：API client 仅清除与当前存储 token 匹配的 401 会话；App 角标、消息列表、搜索、聊天均校验 token/用户/会话或页面代次，忽略旧账号与 `onHide/onUnload` 后的迟到响应；聊天成功上报已读后立即读取服务端总未读刷新 Tab 角标；搜索历史为空时仍显示“搜索历史 / 暂无搜索历史”并隐藏清空；搜索页常显历史区域，空态与清空入口由结构/控制器测试覆盖。
- 学生端 M4A：详情真实预约入口与状态解释、仅使用服务端时段/启用地点的预约表单、按用户+书目分别持久化的预约 UUID 幂等（书 A 未确认不阻塞书 B；超时/5xx 同键重试、冲突/503 保留填写、切换/退出/自动 401 清理）、我的预约双视图/卖家待确认置顶与待办数/接受拒绝取消完成/二次确认与可选原因/服务端 isOverdue/同 conversationId 进会话、操作切后台或下拉刷新不会卡死、冲突后刷新失败禁用旧表单、真实只读预约卡片。回归含页控制器、领域纯函数、幂等存储、API service、结构检查与 live-m4；README 见 `miniprogram/README.md` 的 M4A 增补验收。
- 仍为静态占位或未提供：M4B 举报/申诉/处置/账号封禁 UI 与运营后台治理、审计查询、真实图片上传、真实微信登录/支付/下单/配送。

## 本地启动顺序

1. 在仓库根目录启动当前后端（已含 M2/M3/M4A）：`docker compose -f backend/docker-compose.yml up --build -d`，等待 `http://localhost:3000/health/ready` 返回 `database: up`。
2. 小程序：用微信开发者工具导入 `frontend/miniprogram`，详见子目录 README。
3. 运营后台：在 `frontend/admin` 运行 `pnpm dev`，打开 `http://localhost:5173/admin/`，详见子目录 README。

检测与命令使用各子应用独立依赖，不要从仓库根目录混跑。

## 共同规则

- 每个子应用独立 `package.json`、`pnpm-lock.yaml`、ESLint/TypeScript 配置和 README；在各自目录安装、检查、测试与构建。
- `node_modules/`、`dist/`、`miniprogram_npm/`、构建缓存、真实 `.env`、私有密钥、真实用户数据与 `project.private.config.json` 不提交。
- 只使用 [M2 对接说明](../docs/design/M2-后端前端对接说明.md)、[M3 对接说明](../docs/design/M3-后端前端对接说明.md) 与 [M4A 对接说明](../docs/design/M4-后端前端对接说明.md) 中已有接口；M4B 占位页不请求不存在的治理业务接口；本地默认演示账号/邀请码仅用于开发联调，不写入生产逻辑，不打印 token/Cookie/密码/一次性邀请码明文。
- 接口错误按 `error.code` 处理：429 `RATE_LIMITED` 应提示稍后重试并遵循 `Retry-After`，不要自动快速重试；封禁用户保持只读，已下架/售出的会话保留历史但禁用输入。
- M4A 前端实现以学生端为主，运营后台继续使用 M2 接口；PRD v0.3 与技术方案 v0.2 基线未改动。M3 人工验收步骤见 [M3 用户端验收上手指南](../docs/testing/M3-用户端验收上手指南.md)，M4A 验收要点见小程序 README 的 M4A 增补手动验收。
