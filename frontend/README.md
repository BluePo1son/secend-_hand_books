# frontend · 书巷前端应用

> 当前状态：**M1 工程骨架已落地**。学生端原生微信小程序与内部运营后台分开组织；当前只验证各自工程构建/检查，以及最小登录或 API 连通，不含 M2 业务页面。

## 子应用

| 目录 | 说明 | 技术 |
|---|---|---|
| [`miniprogram/`](./miniprogram/README.md) | 学生端微信小程序 | 微信原生 + TypeScript + WXML/WXSS + Vitest |
| [`admin/`](./admin/README.md) | 内部运营后台 | React 19 + Vite 7 + TypeScript + Ant Design 6 + Vitest |

## 共同规则

- 每个子应用独立 `package.json`、`pnpm-lock.yaml`、ESLint/TypeScript 配置和 README；在各自目录安装、检查、测试与构建。
- `node_modules/`、`dist/`、`miniprogram_npm/`、构建缓存、真实 `.env`、私有密钥、真实用户数据与 `project.private.config.json` 不提交。
- 只在 `.env.example` / `project.private.config.json.example` 提交占位样例；前端代码只通过 HTTPS/本地 API 访问后端，不直连数据库、不持有 AppSecret。

