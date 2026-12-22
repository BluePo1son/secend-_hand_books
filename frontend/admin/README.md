# 运营后台 · M1 工程骨架

仅限本校授权运营人员使用的内部 Web。M1 只提供连通性检查页，**尚未实现管理员登录和任何业务操作**。

## 本地运行

前置：Node.js 24、pnpm 11，后端 API 已在 `http://localhost:3000` 启动。

```bash
cd frontend/admin
pnpm install
pnpm dev
```

- 开发地址：`http://localhost:5173/admin/`
- API 基址默认留空（同源相对路径）；开发和预览时 `/health/*` 由 Vite 代理到 `http://localhost:3000`，生产由反向代理转发
- M1 默认同源部署；前后端分域与 CORS 白名单在后续部署里程碑统一设计，不在本地随意放开跨域
- 页面通过 `GET /health/ready` 显示 API 与 PostgreSQL 是否连通
- 生产构建：`pnpm build`，输出到 `dist/`，部署基础路径为 `/admin/`

## 检查命令

| 命令 | 说明 |
|---|---|
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript 严格检查 |
| `pnpm test` | API 客户端 Vitest 测试 |
| `pnpm build` | TypeScript + Vite 生产构建 |

## 目录与边界

```text
src/
├─ App.tsx              # M1 连通性页与后续模块占位说明
├─ main.tsx             # React + Ant Design 挂载
├─ styles.css
└─ services/api.ts      # 对后端 /health/ready 的最小客户端
```

- 不在前端写任何 AppSecret、数据库密码或管理员默认口令。
- 管理员登录、认证审核、举报处置、申诉复核等将在 M2/M4 接入；M1 页面不调用任何业务写接口。
- `dist/`、`node_modules/`、真实 `.env*` 不提交。
