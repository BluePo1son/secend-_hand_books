# 学生端 · 原生微信小程序（M1 骨架）

当前只有 M1 骨架页：展示书巷品牌、调用后端 fake 登录、保存 bearer token、读取 `/me` 与模拟退出。真实微信 `wx.login`、校内认证及书目/消息/预约页面尚未实现。

## 打开与预览

1. 在微信开发者工具中导入 `frontend/miniprogram` 目录（工程配置 `miniprogramRoot` 指向内部 `miniprogram/`）。
2. M1 使用 `touristappid` 测试号；取得正式 AppID 后在本地工程配置中替换，不把 AppSecret 写入项目。
3. 本地调试时复制 `project.private.config.json.example` 为 `project.private.config.json`，它已被 Git 忽略；开发工具中关闭“校验合法域名”仅用于本机联调。
4. 先启动后端（`http://localhost:3000`）。API 基址在 `miniprogram/config.ts`，真机调试时改为电脑局域网地址或后续测试 HTTPS 域名。
5. 点击「开发模拟登录」→ 后端返回 fake 用户与 token → 页面显示昵称/认证状态；再次进入自动用 token 读取 `/me`；点击退出吊销会话。

## 静态检查与单元测试

前置：Node.js 24、pnpm 11。

```bash
cd frontend/miniprogram
pnpm install
pnpm lint
pnpm typecheck
pnpm test
```

原生小程序由微信开发者工具使用 TypeScript 编译插件构建，不在 CI 中伪造 `wx` 运行时；CI 执行 ESLint、TypeScript 严格检查和纯 TS API 客户端测试。

## 目录

```text
frontend/miniprogram/
├─ project.config.json             # 公共工程配置；touristappid
├─ project.private.config.json.example
├─ miniprogram/
│  ├─ app.ts / app.json / app.wxss
│  ├─ config.ts                    # API_BASE_URL（本机开发默认值）
│  ├─ pages/index/                 # M1 骨架页
│  └─ services/api-client.ts       # 可测试的纯 TS API 客户端 + wx 适配
└─ tests/api-client.test.ts        # token 保存/请求头/错误/登出测试
```

## M1 边界

- fake 登录不产生真实身份，不得用于生产；生产 fake 会被后端配置校验拒绝。
- 不在前端保存 AppSecret、openid 或真实学生材料。
- `node_modules/`、`miniprogram_npm/`、`project.private.config.json` 不提交。

