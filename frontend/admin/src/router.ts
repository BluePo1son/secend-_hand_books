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
    milestone: 'M4',
    description: '举报受理、核实、强制下架与永久移除将在 M4 接入',
  },
  {
    route: '/appeals',
    label: '申诉复核',
    group: 'm4',
    milestone: 'M4',
    description: '卖家申诉、运营复核与结果通知将在 M4 接入',
  },
  {
    route: '/enforcement',
    label: '处置记录与封禁',
    group: 'm4',
    milestone: 'M4',
    description: '账号封禁、解封与卖家处置记录将在 M4 接入',
  },
  {
    route: '/audit',
    label: '审计日志',
    group: 'm4',
    milestone: 'M4',
    description: '管理员审计查询接口尚未开放，将在 M4 接入',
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
  if (route === '/invite-codes') {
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
