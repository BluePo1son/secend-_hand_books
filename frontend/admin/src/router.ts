import { useEffect, useState } from 'react';
import type { AdminRole } from './services/types';

export type AdminRoute =
  | '/login'
  | '/verifications'
  | '/invite-codes'
  | '/locations'
  | '/booking'
  | '/reports'
  | '/appeals'
  | '/enforcement'
  | '/audit';

export const ADMIN_ROUTES: readonly AdminRoute[] = [
  '/login',
  '/verifications',
  '/invite-codes',
  '/locations',
  '/booking',
  '/reports',
  '/appeals',
  '/enforcement',
  '/audit',
];

export interface NavItem {
  route: AdminRoute;
  label: string;
  group: 'm2' | 'm4';
  milestone?: 'M4';
  role?: AdminRole;
  description: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    route: '/verifications',
    label: '认证审核',
    group: 'm2',
    description: '审核校内认证申请，查看说明并通过或驳回',
  },
  {
    route: '/invite-codes',
    label: '邀请码管理',
    group: 'm2',
    role: 'SUPER_ADMIN',
    description: '创建、启停邀请码；仅超级管理员可见',
  },
  {
    route: '/locations',
    label: '预约地点',
    group: 'm2',
    description: '维护校内公共交易地点与展示顺序',
  },
  {
    route: '/booking',
    label: '预约设置',
    group: 'm2',
    description: '配置预约天数、时段、时间窗口与待确认时限',
  },
  {
    route: '/reports',
    label: '举报与处置',
    group: 'm4',
    description: '举报队列、原文摘要与安全处置（强制下架/永久移除按角色）',
  },
  {
    route: '/appeals',
    label: '申诉复核',
    group: 'm4',
    description: '查看申诉与处置依据；OPERATOR 驳回，SUPER_ADMIN 接受并恢复',
  },
  {
    route: '/enforcement',
    label: '账号治理',
    group: 'm4',
    role: 'SUPER_ADMIN',
    description: '从举报目标/申诉人摘要或用户 UUID 进入，封禁/解封仅超级管理员可操作',
  },
  {
    route: '/audit',
    label: '审计日志',
    group: 'm4',
    description: '只读分页查询管理员/用户治理操作留痕，不支持编辑删除或导出',
  },
];

export function normalizeHash(hash: string): AdminRoute {
  const raw = hash.replace(/^#!?/, '');
  const path = (raw.split('?')[0] || '/verifications').replace(/\/+$/, '') || '/verifications';
  return (ADMIN_ROUTES as readonly string[]).includes(path)
    ? (path as AdminRoute)
    : '/verifications';
}

export function canAccessRoute(route: AdminRoute, role: AdminRole): boolean {
  if (route === '/invite-codes' || route === '/enforcement') {
    return role === 'SUPER_ADMIN';
  }
  return true;
}

function currentRoute(): AdminRoute {
  if (typeof window === 'undefined') {
    return '/verifications';
  }
  return normalizeHash(window.location.hash);
}

export function navigate(route: AdminRoute): void {
  if (typeof window === 'undefined') {
    return;
  }
  const target = `#${route}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

export function useHashRoute(): AdminRoute {
  const [route, setRoute] = useState<AdminRoute>(currentRoute);
  useEffect(() => {
    const sync = () => setRoute(currentRoute());
    window.addEventListener('hashchange', sync);
    sync();
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return route;
}

export function routeTitle(route: AdminRoute): string {
  if (route === '/login') {
    return '管理员登录';
  }
  return NAV_ITEMS.find((item) => item.route === route)?.label ?? '运营后台';
}
