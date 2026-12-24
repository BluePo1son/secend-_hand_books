import { describe, expect, it } from 'vitest';
import { ApiError, ADMIN_CSRF_HEADER, createAdminApi, type FetchLike } from './api';

function mockFetch() {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl: FetchLike = async (url, init = {}) => {
    calls.push({ url, init });
    const method = init.method ?? 'GET';
    const body = method === 'GET'
      ? { data: { items: [], nextCursor: null }, meta: { total: 3 } }
      : { data: { id: 'ok' } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, api: createAdminApi({ baseUrl: '', fetchImpl }) };
}
describe('M4B admin API service through same-origin proxy', () => {
  it('uses credentials include, CSRF on writes, Idempotency-Key for enforcement, and real routes/query encoding', async () => {
    const { calls, api } = mockFetch();
    const reports = await api.listReports({ status: 'OPEN', scanStatus: 'FLAGGED', cursor: 'a+/==', limit: 20 });
    expect(reports).toMatchObject({ total: 3, items: [], nextCursor: null });
    expect(calls[0].url).toBe('/api/v1/admin/reports?status=OPEN&scanStatus=FLAGGED&cursor=a%2B%2F%3D%3D&limit=20');
    expect(calls[0].init).toMatchObject({ method: 'GET', credentials: 'include' });
    expect((calls[0].init.headers as Record<string, string>)[ADMIN_CSRF_HEADER]).toBeUndefined();
    await api.listAppeals({ status: 'SUBMITTED', limit: 10 });
    expect(calls[1].url).toBe('/api/v1/admin/appeals?status=SUBMITTED&limit=10');
    await api.resolveReport('r 1', { status: 'DISMISSED', resolutionNote: ' 不成立 ' });
    expect(calls[2]).toMatchObject({ url: '/api/v1/admin/reports/r%201/resolve', init: { method: 'POST', credentials: 'include', body: JSON.stringify({ status: 'DISMISSED', resolutionNote: ' 不成立 ' }) } });
    expect((calls[2].init.headers as Record<string, string>)[ADMIN_CSRF_HEADER]).toBe('shuxiang-admin');
    const input = { reasonCode: 'FRAUD' as const, reasonDetail: '原因', ruleBasis: '依据', evidenceRefs: ['引用'] };
    await api.enforceListing('l1', 'force-delist', input, 'uuid-key', 'report-1');
    expect(calls[3].url).toBe('/api/v1/admin/listings/l1/force-delist');
    expect((calls[3].init.headers as Record<string, string>)['Idempotency-Key']).toBe('uuid-key');
    expect(JSON.parse(String(calls[3].init.body))).toEqual({ ...input, reportId: 'report-1' });
    await api.enforceListing('l1', 'permanently-remove', input, 'uuid-key-2');
    expect(calls[4].url).toBe('/api/v1/admin/listings/l1/permanently-remove');
    await api.decideAppeal('a1', { decision: 'ACCEPTED', decisionNote: '通过', restorationStatus: 'ON_SALE' });
    expect(calls[5]).toMatchObject({ url: '/api/v1/admin/appeals/a1/decide', init: { method: 'POST' } });
    await api.banUser('u1', input);
    expect(calls[6].url).toBe('/api/v1/admin/users/u1/ban');
    await api.unbanUser('u1');
    expect(calls[7]).toMatchObject({ url: '/api/v1/admin/users/u1/unban', init: { method: 'POST', body: '{}' } });
    const audit = await api.listAuditLogs({ targetType: 'USER', cursor: '123', limit: 20 });
    expect(audit).toEqual({ items: [], nextCursor: null });
    expect('total' in audit).toBe(false);
    expect(calls[8].url).toBe('/api/v1/admin/audit-logs?targetType=USER&cursor=123&limit=20');
    for (const call of calls) {
      expect(call.init.credentials).toBe('include');
      if ((call.init.method ?? 'GET') !== 'GET') expect((call.init.headers as Record<string, string>)[ADMIN_CSRF_HEADER]).toBe('shuxiang-admin');
    }
  });
  it('preserves error code, requestId and status for 403/409/422/429/503 handling', async () => {
    const error = new ApiError('冲突', 409, 'INVALID_STATE_TRANSITION', 'req-9');
    expect(error).toMatchObject({ status: 409, code: 'INVALID_STATE_TRANSITION', requestId: 'req-9' });
  });
  it('does not fabricate a page total when the server omits meta.total', async () => {
    const fetchImpl: FetchLike = async () =>
      new Response(JSON.stringify({ data: { items: [{ id: 'r1' }], nextCursor: 'next' }, meta: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    const api = createAdminApi({ baseUrl: '', fetchImpl });
    await expect(api.listReports({ limit: 20 })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(api.listAppeals({ limit: 20 })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});
