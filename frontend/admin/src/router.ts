import { useEffect, useState } from 'react';
import type { AdminRole } from './services/types';

export type AdminRoute =
  | '/login'
  | '/overview'
  | '/users'
  | '/verifications'
  | '/invite-codes'
  | '/listings'
  | '/reservations'
  | '/locations'
  | '/booking'
  | '/reports'
  | '/appeals'
  | '/enforcement'
  | '/audit';

export const ADMIN_ROUTES: readonly AdminRoute[] = [
  '/login',
  '/overview',
  '/users',
  '/verifications',
  '/invite-codes',
  '/listings',
  '/reservations',
  '/locations',
  '/booking',
  '/reports',
  '/appeals',
  '/enforcement',
  '/audit',
];

export type NavGroup = 'overview' | 'users' | 'content' | 'governance' | 'audit';

export const NAV_GROUPS: readonly { key: NavGroup; label: string }[] = [
  { key: 'overview', label: '总览' },
  { key: 'users', label: '用户与准入' },
  { key: 'content', label: '内容与交易' },
  { key: 'governance', label: '风险与治理' },
  { key: 'audit', label: '审计' },
];

export interface NavItem {
  route: AdminRoute;
  label: string;
  group: NavGroup;
  role?: AdminRole;
  description: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    route: '/overview',
    label: '运营总览',
    group: 'overview',
    description: '查看平台运行指标、待办与按日趋势',
  },
  {
    route: '/users',
    label: '用户管理',
    group: 'users',
    description: '检索用户，查看认证、封禁与处置申诉摘要',
  },
  {
    route: '/verifications',
    label: '认证审核',
    group: 'users',
    description: '审核校内认证申请，查看说明并通过或驳回',
  },
  {
    route: '/invite-codes',
    label: '邀请码管理',
    group: 'users',
    role: 'SUPER_ADMIN',
    description: '创建、启停邀请码；仅超级管理员可见',
  },
  {
    route: '/enforcement',
    label: '账号治理',
    group: 'users',
    role: 'SUPER_ADMIN',
    description: '搜索或带入用户目标并执行封禁或解封',
  },
  {
    route: '/listings',
    label: '书目管理',
    group: 'content',
    description: '只读检索书目与详情，查看处置、预约与举报摘要',
  },
  {
    route: '/reservations',
    label: '预约查询',
    group: 'content',
    description: '按状态、面交日、书目与买卖双方查询预约',
  },
  {
    route: '/locations',
    label: '预约地点',
    group: 'content',
    description: '维护校内公共交易地点与展示顺序',
  },
  {
    route: '/booking',
    label: '预约设置',
    group: 'content',
    description: '配置预约天数、时段、时间窗口与待确认时限',
  },
  {
    route: '/reports',
    label: '举报与处置',
    group: 'governance',
    description: '查看举报、判定处置并归档',
  },
  {
    route: '/appeals',
    label: '申诉复核',
    group: 'governance',
    description: '查看申诉与处置依据，驳回或按权限接受并恢复',
  },
  {
    route: '/audit',
    label: '审计日志',
    group: 'audit',
    description: '只读查询管理操作留痕',
  },
];

export type RouteQuery = Readonly<Record<string, string>>;
export type RouteQueryInput = Readonly<Record<string, string | number | null | undefined>>;

export interface GovernanceTargetState {
  id: string;
  nickname?: string;
  status?: 'ACTIVE' | 'BANNED';
  source: string;
}

export interface AdminHistoryState {
  governanceTarget?: GovernanceTargetState;
}

export interface HashLocation {
  route: AdminRoute;
  query: RouteQuery;
}

export interface NavigateOptions {
  replace?: boolean;
  state?: AdminHistoryState | null;
}

function normalizePath(rawPath: string): AdminRoute {
  const path = (rawPath || '/verifications').replace(/\/+$/, '') || '/verifications';
  return (ADMIN_ROUTES as readonly string[]).includes(path)
    ? (path as AdminRoute)
    : '/verifications';
}

export function parseHashLocation(hash: string): HashLocation {
  const raw = hash.replace(/^#!?/, '');
  const separator = raw.indexOf('?');
  const rawPath = separator >= 0 ? raw.slice(0, separator) : raw;
  const route = normalizePath(rawPath);
  const knownRoute = (ADMIN_ROUTES as readonly string[]).includes(
    (rawPath || '/verifications').replace(/\/+$/, '') || '/verifications',
  );
  const query: Record<string, string> = {};
  if (separator >= 0 && knownRoute) {
    for (const [key, value] of new URLSearchParams(raw.slice(separator + 1))) {
      query[key] = value;
    }
  }
  return { route, query };
}

export function normalizeHash(hash: string): AdminRoute {
  return parseHashLocation(hash).route;
}

export function canAccessRoute(route: AdminRoute, role: AdminRole): boolean {
  if (route === '/invite-codes' || route === '/enforcement') {
    return role === 'SUPER_ADMIN';
  }
  return true;
}

export function buildHash(route: AdminRoute, query: RouteQueryInput = {}): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(query).sort()) {
    const value = query[key];
    if (value !== undefined && value !== null && String(value) !== '') {
      params.set(key, String(value));
    }
  }
  const search = params.toString();
  return `#${route}${search ? `?${search}` : ''}`;
}

function currentLocation(): HashLocation {
  if (typeof window === 'undefined') {
    return { route: '/verifications', query: {} };
  }
  return parseHashLocation(window.location.hash);
}

export function readNavigationState(): AdminHistoryState | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const state = window.history.state as unknown;
  return state && typeof state === 'object' ? (state as AdminHistoryState) : null;
}

export function navigate(
  route: AdminRoute,
  query: RouteQueryInput = {},
  options: NavigateOptions = {},
): void {
  if (typeof window === 'undefined') {
    return;
  }
  const target = buildHash(route, query);
  const state = options.state ?? null;
  const hashChanged = window.location.hash !== target;
  if (options.replace) {
    window.history.replaceState(state, '', target);
    window.dispatchEvent(new Event('hashchange'));
    return;
  }
  if (!hashChanged && options.state === undefined) {
    return;
  }
  window.history.pushState(state, '', target);
  window.dispatchEvent(new Event('hashchange'));
}

export function useHashLocation(): HashLocation {
  const [location, setLocation] = useState<HashLocation>(currentLocation);
  useEffect(() => {
    const sync = () => setLocation(currentLocation());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    sync();
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);
  return location;
}

export function routeTitle(route: AdminRoute): string {
  if (route === '/login') {
    return '管理员登录';
  }
  return NAV_ITEMS.find((item) => item.route === route)?.label ?? '运营后台';
}
