import { describe, expect, it } from 'vitest';
import {
  ADMIN_ROUTES,
  canAccessRoute,
  NAV_ITEMS,
  normalizeHash,
} from './router';

describe('admin hash routing and role visibility', () => {
  it('normalizes known hash routes and defaults unknown/empty hashes to verifications', () => {
    expect(normalizeHash('#/locations')).toBe('/locations');
    expect(normalizeHash('#/booking')).toBe('/booking');
    expect(normalizeHash('#/login')).toBe('/login');
    expect(normalizeHash('')).toBe('/verifications');
    expect(normalizeHash('#/not-a-route')).toBe('/verifications');
    expect(ADMIN_ROUTES).toContain('/audit');
  });

  it('exposes invite codes and account governance only to SUPER_ADMIN while enabling M4B pages', () => {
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
    for (const route of ['/reports', '/appeals', '/enforcement', '/audit']) {
      const item = NAV_ITEMS.find((entry) => entry.route === route);
      expect(item?.milestone).toBeUndefined();
      expect(item?.description).not.toContain('将在 M4');
    }
  });
});
