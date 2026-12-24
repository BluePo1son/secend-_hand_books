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

  it('uses query parameters for verification status filters and returns meta.total', async () => {
    const fetchImpl = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async () =>
        jsonResponse({ data: { items: [], nextCursor: 'cursor-1' }, meta: { total: 7 } }),
    );
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    await expect(api.listVerifications('PENDING')).resolves.toEqual({
      items: [],
      nextCursor: 'cursor-1',
      total: 7,
    });
    await api.listVerifications();
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/v1/admin/verifications?status=PENDING');
    expect(fetchImpl.mock.calls[1][0]).toBe('/api/v1/admin/verifications');
  });

  it('sends CSRF-protected writes for review, invite codes, locations and booking settings', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ data: { items: [], nextCursor: null }, meta: { total: 0 } }),
    );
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

  it('calls Phase 2 read-only query endpoints with filters and returns meta.total pages', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ data: { items: [], nextCursor: 'next-1' }, meta: { total: 3 } }),
    );
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    await api.getOverview({ from: '2026-12-18', to: '2026-12-24' });
    await expect(
      api.listAdminListings({
        q: '数学',
        status: 'ON_SALE',
        category: 'TEXTBOOK',
        sellerId: 'seller-1',
        from: '2026-12-01',
        to: '2026-12-24',
        cursor: 'c1',
        limit: 20,
      }),
    ).resolves.toEqual({ items: [], nextCursor: 'next-1', total: 3 });
    await api.listAdminUsers({ q: '同学', status: 'BANNED', verification: 'VERIFIED', limit: 20 });
    await api.listAdminReservations({
      status: 'CONFIRMED',
      listingId: 'l1',
      buyerId: 'b1',
      sellerId: 's1',
      from: '2026-12-01',
      to: '2026-12-24',
      slotDate: '2026-12-24',
      limit: 20,
    });
    await api.getAdminListing('listing-1');
    await api.getAdminUser('user-1');
    await api.getAdminReservation('reservation-1');
    await api.listAuditLogs({
      targetType: 'USER',
      actorType: 'ADMIN',
      actorId: 'admin-1',
      action: 'USER_BANNED',
      keyword: '诈骗',
      from: '2026-12-01',
      to: '2026-12-24',
      cursor: '123',
      limit: 20,
    });

    const calls = fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>;
    const urls = calls.map(([url]) => url);
    expect(urls[0]).toBe('/api/v1/admin/overview?from=2026-12-18&to=2026-12-24');
    expect(urls[1]).toBe(
      `/api/v1/admin/listings?q=${encodeURIComponent('数学')}&status=ON_SALE&category=TEXTBOOK&sellerId=seller-1&from=2026-12-01&to=2026-12-24&cursor=c1&limit=20`,
    );
    expect(urls[2]).toBe(
      `/api/v1/admin/users?q=${encodeURIComponent('同学')}&status=BANNED&verification=VERIFIED&limit=20`,
    );
    expect(urls[3]).toBe(
      '/api/v1/admin/reservations?status=CONFIRMED&listingId=l1&buyerId=b1&sellerId=s1&from=2026-12-01&to=2026-12-24&slotDate=2026-12-24&limit=20',
    );
    expect(urls[4]).toBe('/api/v1/admin/listings/listing-1');
    expect(urls[5]).toBe('/api/v1/admin/users/user-1');
    expect(urls[6]).toBe('/api/v1/admin/reservations/reservation-1');
    expect(urls[7]).toBe(
      `/api/v1/admin/audit-logs?targetType=USER&actorType=ADMIN&actorId=admin-1&action=USER_BANNED&keyword=${encodeURIComponent('诈骗')}&from=2026-12-01&to=2026-12-24&cursor=123&limit=20`,
    );
    for (const [, init] of calls) {
      expect(init.method).toBe('GET');
      expect(init.credentials).toBe('include');
      expect((init.headers as Record<string, string>)[ADMIN_CSRF_HEADER]).toBeUndefined();
    }
  });

  it('downloads audit log exports as CSV blobs and maps export errors to ApiError', async () => {
    const csv = '\uFEFFid,createdAt\r\n1,2026-12-24T00:00:00.000Z\r\n';
    const fetchImpl = vi.fn(async () =>
      new Response(csv, {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="audit-logs-2026-12-18_2026-12-24.csv"',
        },
      }),
    );
    const api = createAdminApi({ baseUrl: '', fetchImpl });

    const result = await api.exportAuditLogs({
      from: '2026-12-18',
      to: '2026-12-24',
      targetType: 'USER',
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/v1/admin/audit-logs/export?from=2026-12-18&to=2026-12-24&targetType=USER',
      { method: 'GET', headers: { Accept: 'text/csv' }, credentials: 'include' },
    );
    expect(result.filename).toBe('audit-logs-2026-12-18_2026-12-24.csv');
    expect(await result.blob.text()).toContain('id,createdAt');

    const errorApi = createAdminApi({
      baseUrl: '',
      fetchImpl: vi.fn(async () =>
        jsonResponse(
          { error: { code: 'EXPORT_RANGE_REQUIRED', message: '缺少日期范围', requestId: 'req-export-1' } },
          422,
        ),
      ),
    });
    await expect(
      errorApi.exportAuditLogs({ from: '2026-12-18', to: '2026-12-24' }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'EXPORT_RANGE_REQUIRED',
      requestId: 'req-export-1',
    });
  });
});
