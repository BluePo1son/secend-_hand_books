export const API_BASE_URL = 'http://127.0.0.1:3000/api/v1';

/**
 * Demo accounts and fake login are only exposed when the local development API is configured.
 * Real WeChat login is an M5 integration and is intentionally not emulated as production auth.
 */
export const ENABLE_DEMO_LOGIN = /^https?:\/\/(127\.0\.0\.1|localhost)(?::\d+)?\//.test(
  API_BASE_URL,
);

export const DEMO_ACCOUNTS = [
  { code: 'demo-buyer', label: '陈同学 · 已认证买家', hint: '直接浏览、发布与管理书目' },
  { code: 'demo-seller', label: '林同学 · 已认证卖家', hint: '名下已有 10 条演示书目' },
  { code: 'demo-new', label: '新同学 · 未认证演示', hint: '演示认证拦截与邀请码兑换' },
] as const;

export const DEMO_INVITE_CODE = 'SHUXIANG-DEMO-2026';
