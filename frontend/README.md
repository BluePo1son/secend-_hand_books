# frontend · 书巷前端应用

> 当前状态：**M2 前端演示已接入真实后端**。学生端原生微信小程序与内部运营后台分开组织，均只调用 M2 已有接口；M3/M4 页面仅保留明确标注的静态占位。全部为本机开发联调环境（fake 微信登录、fake 内容安全、邀请码认证），不代表生产可用。

## 子应用

| 目录 | 说明 | 技术 |
|---|---|---|
| [`miniprogram/`](./miniprogram/README.md) | 学生端微信小程序 | 微信原生 + TypeScript + WXML/WXSS + Vitest |
| [`admin/`](./admin/README.md) | 内部运营后台 | React 19 + Vite 7 + TypeScript + Ant Design 6 + Vitest |

## 已完成的 M2 演示范围

- 学生端：fake 登录、本机会话恢复、认证拦截与邀请码兑换（人工/模拟适配器时支持文字说明）、登录/认证后的安全深链回跳、四分类真实书目、卡片与分页/空错态、详情、发布（按用户持久化的 UUID `Idempotency-Key`）、我的发布、`PUT` 编辑、下架、重新上架、个人与认证状态。
- 运营后台：管理员登录/登出/会话恢复、同源代理与 HttpOnly Cookie、认证审核通过/驳回、邀请码创建/列表/启停（仅 `SUPER_ADMIN`）、地点管理、预约设置、M4 静态占位。
- 不提供可用功能的占位：搜索、留言/会话、预约创建/时段、我的预约、举报/申诉/处置/账号封禁、审计查询、真实图片上传、真实微信登录/支付/下单/配送。

## 本地启动顺序

1. 在仓库根目录启动 M2 后端：`docker compose -f backend/docker-compose.yml up --build -d`，等待 `http://localhost:3000/health/ready` 返回 `database: up`。
2. 小程序：用微信开发者工具导入 `frontend/miniprogram`，详见子目录 README。
3. 运营后台：在 `frontend/admin` 运行 `pnpm dev`，打开 `http://localhost:5173/admin/`，详见子目录 README。

检测与命令使用各子应用独立依赖，不要从仓库根目录混跑。

## 共同规则

- 每个子应用独立 `package.json`、`pnpm-lock.yaml`、ESLint/TypeScript 配置和 README；在各自目录安装、检查、测试与构建。
- `node_modules/`、`dist/`、`miniprogram_npm/`、构建缓存、真实 `.env`、私有密钥、真实用户数据与 `project.private.config.json` 不提交。
- 只使用 M2 对接说明中已有接口；本地默认演示账号/邀请码仅用于开发联调，不写入生产逻辑，不打印 token/Cookie/密码/一次性邀请码明文。
- 本轮前端功能只修改 `frontend/`，未修改后端、PRD/技术方案基线或数据库结构；验收时另修正了 M2 对接说明中“登录请求头”的一处自相矛盾描述（见独立文档修正）。
