// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ROUTES,
  NAV_GROUPS,
  NAV_ITEMS,
  buildHash,
  canAccessRoute,
  navigate,
  normalizeHash,
  parseHashLocation,
  readNavigationState,
} from './router';

describe('admin hash routing, URL query and role visibility', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '#/verifications');
  });

  it('normalizes known hash routes, strips query from the path and discards query on unknown paths', () => {
    expect(normalizeHash('#/locations')).toBe('/locations');
    expect(normalizeHash('#/booking')).toBe('/booking');
    expect(normalizeHash('#/login')).toBe('/login');
    expect(normalizeHash('')).toBe('/verifications');
    expect(normalizeHash('#/not-a-route?status=OPEN')).toBe('/verifications');
    expect(parseHashLocation('#/reports?status=OPEN&id=abc')).toEqual({
      route: '/reports',
      query: { status: 'OPEN', id: 'abc' },
    });
    expect(parseHashLocation('#/not-a-route?status=OPEN')).toEqual({
      route: '/verifications',
      query: {},
    });
    expect(ADMIN_ROUTES).toContain('/audit');
  });

  it('builds deterministic shareable hashes and skips empty values', () => {
    expect(buildHash('/reports', { status: 'OPEN', scanStatus: 'FLAGGED', pages: undefined, id: '' })).toBe(
      '#/reports?scanStatus=FLAGGED&status=OPEN',
    );
    expect(buildHash('/audit')).toBe('#/audit');
  });

  it('writes query and in-tab governance snapshot into history without putting nickname/status in the URL', () => {
    const listener = vi.fn();
    window.addEventListener('hashchange', listener);
    navigate(
      '/enforcement',
      { id: '550e8400-e29b-41d4-a716-446655440000', source: 'appeal' },
      {
        state: {
          governanceTarget: {
            id: '550e8400-e29b-41d4-a716-446655440000',
            nickname: '卖家摘要',
            status: 'BANNED',
            source: '申诉人',
          },
        },
      },
    );
    expect(window.location.hash).toBe(
      '#/enforcement?id=550e8400-e29b-41d4-a716-446655440000&source=appeal',
    );
    expect(window.location.hash).not.toContain('卖家摘要');
    expect(window.location.hash).not.toContain('BANNED');
    expect(readNavigationState()?.governanceTarget).toMatchObject({
      nickname: '卖家摘要',
      source: '申诉人',
    });
    expect(listener).toHaveBeenCalledTimes(1);
    navigate('/audit', { targetType: 'REPORT' });
    expect(readNavigationState()).toBeNull();
    expect(window.location.hash).toBe('#/audit?targetType=REPORT');
    window.removeEventListener('hashchange', listener);
  });

  it('exposes business domains and SUPER_ADMIN-only pages without milestone labels', () => {
    expect(NAV_GROUPS.map((group) => group.label)).toEqual([
      '总览',
      '用户与准入',
      '内容与交易',
      '风险与治理',
      '审计',
    ]);
    expect(NAV_ITEMS.map((item) => item.route)).toEqual([
      '/overview',
      '/users',
      '/verifications',
      '/invite-codes',
      '/enforcement',
      '/listings',
      '/reservations',
      '/locations',
      '/booking',
      '/reports',
      '/appeals',
      '/audit',
    ]);
    expect(ADMIN_ROUTES).toEqual(expect.arrayContaining(['/overview', '/users', '/listings', '/reservations']));
    expect(normalizeHash('#/overview')).toBe('/overview');
    expect(normalizeHash('#/users?q=书')).toBe('/users');
    expect(normalizeHash('#/listings?status=ON_SALE')).toBe('/listings');
    expect(normalizeHash('#/reservations?status=CONFIRMED')).toBe('/reservations');
    expect(canAccessRoute('/overview', 'OPERATOR')).toBe(true);
    expect(canAccessRoute('/users', 'OPERATOR')).toBe(true);
    expect(canAccessRoute('/listings', 'OPERATOR')).toBe(true);
    expect(canAccessRoute('/reservations', 'OPERATOR')).toBe(true);
    expect(canAccessRoute('/invite-codes', 'SUPER_ADMIN')).toBe(true);
    expect(canAccessRoute('/invite-codes', 'OPERATOR')).toBe(false);
    expect(canAccessRoute('/locations', 'OPERATOR')).toBe(true);
    expect(canAccessRoute('/audit', 'OPERATOR')).toBe(true);
    expect(canAccessRoute('/enforcement', 'OPERATOR')).toBe(false);
    expect(canAccessRoute('/enforcement', 'SUPER_ADMIN')).toBe(true);
    expect(canAccessRoute('/reports', 'OPERATOR')).toBe(true);
    expect(canAccessRoute('/appeals', 'OPERATOR')).toBe(true);
    expect(NAV_ITEMS.filter((item) => item.role === 'SUPER_ADMIN').map((item) => item.route)).toEqual([
      '/invite-codes',
      '/enforcement',
    ]);
    expect(NAV_ITEMS.map((item) => item.label).join('|')).not.toMatch(/M2|M4B|本地联调|演示/);
    for (const item of NAV_ITEMS) {
      expect(Object.prototype.hasOwnProperty.call(item, 'milestone')).toBe(false);
    }
  });
});
