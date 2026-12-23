import { describe, expect, it, vi } from 'vitest';
import { ADMIN_CSRF_HEADER, ADMIN_CSRF_VALUE, ApiError, createAdminApi } from './api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const admin = {
  id: 'admin-1',
  username: 'admin',
  role: 'SUPER_ADMIN' as const,
};

describe('admin same-origin API client', () => {
  it('checks readiness with a relative URL and credentials included', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ data: { status: 'ok', service: 'shuxiang-api', database: 'up' } }),
    );
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    await expect(api.getReadiness()).resolves.toEqual({
      status: 'ok',
      service: 'shuxiang-api',
      database: 'up',
    });
    expect(fetchImpl).toHaveBeenCalledWith('/health/ready', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'include',
    });
  });

  it('logs in with a relative URL, credentials, JSON body and the admin CSRF header', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ data: { admin, expiresAt: '2026-12-22T09:00:00.000Z' } }),
    );
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    await expect(api.login('admin', 'local-password')).resolves.toEqual({
      admin,
      expiresAt: '2026-12-22T09:00:00.000Z',
    });
    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/admin/auth/login', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'content-type': 'application/json',
        [ADMIN_CSRF_HEADER]: ADMIN_CSRF_VALUE,
      },
      credentials: 'include',
      body: JSON.stringify({ username: 'admin', password: 'local-password' }),
    });
  });

  it('restores the current admin with GET and sends CSRF on logout even without a body', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: admin }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    await expect(api.getMe()).resolves.toEqual(admin);
    expect(fetchImpl).toHaveBeenNthCalledWith(1, '/api/v1/admin/auth/me', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'include',
    });

    await expect(api.logout()).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenNthCalledWith(2, '/api/v1/admin/auth/logout', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        [ADMIN_CSRF_HEADER]: ADMIN_CSRF_VALUE,
      },
      credentials: 'include',
    });
  });

  it('surfaces structured API errors including requestId and invalid-session code', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(
        {
          error: {
            code: 'ADMIN_AUTH_INVALID_SESSION',
            message: '管理员登录状态已失效，请重新登录',
            requestId: 'req-admin-1',
          },
        },
        401,
      ),
    );
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    const error = await api.getMe().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 401,
      code: 'ADMIN_AUTH_INVALID_SESSION',
      message: '管理员登录状态已失效，请重新登录',
      requestId: 'req-admin-1',
    });
  });

  it('maps network and malformed success responses to stable client errors', async () => {
    const network = createAdminApi({
      baseUrl: '',
      fetchImpl: vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    });
    await expect(network.getReadiness()).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });

    const malformed = createAdminApi({
      baseUrl: '',
      fetchImpl: vi.fn(async () => new Response('<html>not json</html>', { status: 200 })),
    });
    await expect(malformed.getReadiness()).rejects.toMatchObject({
      status: 200,
      code: 'INVALID_RESPONSE',
    });
  });

  it('uses query parameters for verification status filters', async () => {
    const fetchImpl = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async () => jsonResponse({ data: { items: [] } }),
    );
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    await api.listVerifications('PENDING');
    await api.listVerifications();
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/v1/admin/verifications?status=PENDING');
    expect(fetchImpl.mock.calls[1][0]).toBe('/api/v1/admin/verifications');
  });

  it('sends CSRF-protected writes for review, invite codes, locations and booking settings', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: {} }));
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    await api.approveVerification('verification-1');
    await api.rejectVerification('verification-1', '说明不完整');
    await api.createInviteCode({
      batchLabel: '第一批',
      expiresAt: '2027-01-31T15:59:59.000Z',
      maxUses: 30,
    });
    await api.setInviteCodeEnabled('invite-1', false);
    await api.createLocation({ name: '图书馆门口', enabled: true, sortOrder: 1 });
    await api.updateLocation('location-1', { enabled: false });
    await api.updateBookingSettings({ bookingDays: 7, slotMinutes: 30 });

    const calls = fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls.map(([url]) => url)).toEqual([
      '/api/v1/admin/verifications/verification-1/approve',
      '/api/v1/admin/verifications/verification-1/reject',
      '/api/v1/admin/invite-codes',
      '/api/v1/admin/invite-codes/invite-1',
      '/api/v1/admin/locations',
      '/api/v1/admin/locations/location-1',
      '/api/v1/admin/settings/booking',
    ]);
    expect(calls.map(([, init]) => init.method)).toEqual([
      'POST',
      'POST',
      'POST',
      'PATCH',
      'POST',
      'PATCH',
      'PATCH',
    ]);
    for (const [, init] of calls) {
      expect(init.credentials).toBe('include');
      expect((init.headers as Record<string, string>)[ADMIN_CSRF_HEADER]).toBe(ADMIN_CSRF_VALUE);
    }
    expect(JSON.parse(String(calls[0][1].body))).toEqual({});
    expect(JSON.parse(String(calls[1][1].body))).toEqual({ reason: '说明不完整' });
    expect(JSON.parse(String(calls[3][1].body))).toEqual({ enabled: false });
    expect(JSON.parse(String(calls[5][1].body))).toEqual({ enabled: false });
    expect(JSON.parse(String(calls[6][1].body))).toEqual({ bookingDays: 7, slotMinutes: 30 });

    await api.listInviteCodes();
    await api.listLocations();
    await api.getBookingSettings();
  });
});
