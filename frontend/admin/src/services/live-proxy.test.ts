import { describe, expect, it } from 'vitest';
import { ApiError, createAdminApi, type FetchLike } from './api';

const env = (
  globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }
).process?.env;
const enabled = env?.LIVE_ADMIN === '1';
const origin = env?.LIVE_ADMIN_ORIGIN ?? 'http://127.0.0.1:5173';
const adminPassword = env?.LIVE_ADMIN_PASSWORD ?? '';
const operatorPassword = env?.LIVE_OPERATOR_PASSWORD ?? '';

/**
 * Optional real integration through the running Vite same-origin proxy.
 * Credentials come only from the shell environment; normal unit runs skip this suite.
 */
describe.skipIf(!enabled)('live admin M2 backend through the Vite proxy', () => {
  it('restores/login/logout with an HttpOnly cookie, exercises M2 writes, and enforces SUPER_ADMIN invite RBAC', async () => {
    expect(adminPassword).not.toBe('');
    expect(operatorPassword).not.toBe('');
    let cookie = '';
    let loginSetCookie = '';
    const fetchImpl: FetchLike = async (input, init = {}) => {
      const headers = new Headers(init.headers);
      if (cookie) {
        headers.set('Cookie', cookie);
      }
      const response = await fetch(`${origin}${input}`, { ...init, headers });
      const getSetCookie = (
        response.headers as Headers & { getSetCookie?: () => string[] }
      ).getSetCookie?.();
      const rawCookies = getSetCookie?.length
        ? getSetCookie
        : [response.headers.get('set-cookie') ?? ''];
      const sessionCookie = rawCookies.find((value) =>
        value.startsWith('shuxiang_admin_session='),
      );
      if (input.endsWith('/auth/login') && response.ok && sessionCookie) {
        loginSetCookie = sessionCookie;
        cookie = sessionCookie.split(';')[0];
      }
      if (input.endsWith('/auth/logout') && response.status === 204) {
        cookie = '';
      }
      return response;
    };

    const api = createAdminApi({ baseUrl: '', fetchImpl });
    const suffix = Date.now().toString().slice(-6);
    let createdInviteId: string | null = null;
    let originalBooking: Awaited<ReturnType<typeof api.getBookingSettings>> | null = null;
    let originalLocation: Awaited<ReturnType<typeof api.listLocations>>['items'][number] | null =
      null;

    try {
      await expect(api.getReadiness()).resolves.toMatchObject({ status: 'ok', database: 'up' });
      await expect(api.getMe()).rejects.toMatchObject({ status: 401, code: 'ADMIN_AUTH_REQUIRED' });

      const superSession = await api.login('admin', adminPassword);
      expect(superSession.admin).toMatchObject({ username: 'admin', role: 'SUPER_ADMIN' });
      expect(superSession.expiresAt).toBeTruthy();
      expect(loginSetCookie).toContain('HttpOnly');
      expect(loginSetCookie).toContain('SameSite=Strict');
      expect(loginSetCookie).toContain('Path=/api/v1/admin');
      expect(loginSetCookie).toContain('Max-Age=7200');
      expect(cookie.startsWith('shuxiang_admin_session=')).toBe(true);
      await expect(api.getMe()).resolves.toMatchObject({ username: 'admin', role: 'SUPER_ADMIN' });

      const verifications = await api.listVerifications('ALL');
      expect(Array.isArray(verifications.items)).toBe(true);
      await expect(api.listVerifications('PENDING')).resolves.toEqual(
        expect.objectContaining({ items: expect.any(Array) }),
      );

      const created = await api.createInviteCode({
        batchLabel: `前端代理联调临时批次 ${suffix}`,
        expiresAt: '2027-01-31T15:59:59.000Z',
        maxUses: 3,
      });
      createdInviteId = created.id;
      expect(created).toMatchObject({ enabled: true, usedCount: 0, maxUses: 3 });
      expect(created.code).toMatch(/^SX-[A-Z0-9]+$/);
      const inviteList = await api.listInviteCodes();
      const listedInvite = inviteList.items.find((item) => item.id === created.id);
      expect(listedInvite).toMatchObject({ enabled: true, batchLabel: created.batchLabel });
      expect(listedInvite).not.toHaveProperty('code');
      expect(JSON.stringify(inviteList)).not.toContain(created.code);
      const disabledInvite = await api.setInviteCodeEnabled(created.id, false);
      expect(disabledInvite).toMatchObject({ id: created.id, enabled: false });

      const locations = await api.listLocations();
      expect(locations.items.length).toBeGreaterThanOrEqual(3);
      originalLocation = locations.items[0];
      const toggled = await api.updateLocation(originalLocation.id, {
        enabled: !originalLocation.enabled,
      });
      expect(toggled.enabled).toBe(!originalLocation.enabled);
      const restored = await api.updateLocation(originalLocation.id, {
        enabled: originalLocation.enabled,
      });
      expect(restored).toMatchObject({
        id: originalLocation.id,
        enabled: originalLocation.enabled,
      });
      const tempLocation = await api.createLocation({
        name: `前端代理联调临时地点 ${suffix}`,
        enabled: false,
        sortOrder: 9998,
      });
      expect(tempLocation).toMatchObject({ enabled: false, sortOrder: 9998 });
      const updatedLocation = await api.updateLocation(tempLocation.id, {
        name: `前端代理联调临时地点 ${suffix}（已编辑）`,
        sortOrder: 9997,
        enabled: false,
      });
      expect(updatedLocation).toMatchObject({
        name: `前端代理联调临时地点 ${suffix}（已编辑）`,
        sortOrder: 9997,
        enabled: false,
      });

      originalBooking = await api.getBookingSettings();
      const changedBooking = await api.updateBookingSettings({
        pendingTtlHours: originalBooking.pendingTtlHours === 25 ? 26 : 25,
      });
      expect(changedBooking).toMatchObject({
        bookingDays: originalBooking.bookingDays,
        slotMinutes: originalBooking.slotMinutes,
        dayStart: originalBooking.dayStart,
        dayEnd: originalBooking.dayEnd,
      });
      await api.updateBookingSettings(originalBooking);
      await expect(api.getBookingSettings()).resolves.toEqual(originalBooking);

      await api.logout();
      await expect(api.getMe()).rejects.toBeInstanceOf(ApiError);
      await expect(api.getMe()).rejects.toMatchObject({ status: 401, code: 'ADMIN_AUTH_REQUIRED' });

      const operatorSession = await api.login('operator', operatorPassword);
      expect(operatorSession.admin).toMatchObject({ username: 'operator', role: 'OPERATOR' });
      await expect(api.listVerifications('PENDING')).resolves.toEqual(
        expect.objectContaining({ items: expect.any(Array) }),
      );
      await expect(api.listInviteCodes()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
      await expect(api.getBookingSettings()).resolves.toEqual(originalBooking);
      await api.logout();
    } finally {
      if (createdInviteId) {
        // Login again only if the main path failed before disabling the temporary code.
        try {
          if (!cookie) {
            await api.login('admin', adminPassword);
          }
          await api.setInviteCodeEnabled(createdInviteId, false);
        } catch {
          // Best-effort cleanup; the main assertion failure remains the useful error.
        }
      }
      if (originalBooking) {
        try {
          if (!cookie) {
            await api.login('admin', adminPassword);
          }
          await api.updateBookingSettings(originalBooking);
        } catch {
          // Best-effort restore.
        }
      }
      if (originalLocation) {
        try {
          if (!cookie) {
            await api.login('admin', adminPassword);
          }
          await api.updateLocation(originalLocation.id, { enabled: originalLocation.enabled });
        } catch {
          // Best-effort restore.
        }
      }
      if (cookie) {
        try {
          await api.logout();
        } catch {
          // Do not hide the original failure.
        }
      }
    }
  }, 30000);
});
