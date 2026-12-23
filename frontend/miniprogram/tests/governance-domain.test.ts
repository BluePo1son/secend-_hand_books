import { describe, expect, it } from 'vitest';
import { ApiError, createApiClient, SESSION_TOKEN_KEY, type ApiStorage, type ApiTransport } from '../miniprogram/services/api-client';
import { createApiService, type EnforcementCaseView, type ReportView } from '../miniprogram/services/api';
import { createReportIntentManager, clearReportIntentForUser, reportIntentStorageKey } from '../miniprogram/services/report-idempotency';
import {
  formatGovernanceError, parseEvidenceLines, toAppealItemView, toCaseItemView, toReportItemView, validateAppealForm,
  validateReportForm,
} from '../miniprogram/utils/governance';

const report: ReportView = {
  id: 'report-1', targetType: 'MESSAGE', targetId: '9007199254740993', reasonCode: 'FRAUD', detail: ' 保留为纯文本 https://example.invalid/a <b>x</b> ',
  status: 'OPEN', scanStatus: 'FLAGGED', resolutionNote: null, createdAt: '2026-12-23T06:00:00.000Z', handledAt: null,
};
function caseView(overrides: Partial<EnforcementCaseView> = {}): EnforcementCaseView {
  return {
    id: 'case-1', listingId: 'listing-1', caseType: 'PERMANENT_REMOVE', status: 'ACTIVE', reasonCode: 'PROHIBITED_BOOK',
    reasonDetail: '具体原因', ruleBasis: '规则依据', evidenceRefs: ['文本引用一'], previousListingStatus: 'ON_SALE',
    createdAt: '2026-12-23T06:00:00.000Z', revokedAt: null, restorationStatus: null,
    listing: { id: 'listing-1', title: '被处置书目', priceCents: 2800, status: 'REMOVED', coverPlaceholder: 'cover_textbook' },
    latestAppeal: null, ...overrides,
  };
}
function storage(): ApiStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
}
describe('M4B student governance domain', () => {
  it('validates report reasons, target, trimmed 500-codepoint detail and appeal/evidence bounds', () => {
    expect(validateReportForm({ targetType: 'LISTING', targetId: ' listing-1 ', reasonCode: 'FRAUD', detail: `  ${'📚'.repeat(500)}  ` })).toMatchObject({ ok: true, detailLength: 500, payload: { targetId: 'listing-1', detail: '📚'.repeat(500) } });
    expect(validateReportForm({ targetType: 'LISTING', targetId: 'x', reasonCode: 'FRAUD', detail: '📚'.repeat(501) })).toMatchObject({ ok: false, field: 'detail' });
    expect(validateReportForm({ targetType: 'USER', targetId: 'x', reasonCode: 'UNKNOWN', detail: '' })).toMatchObject({ ok: false, field: 'reason' });
    expect(validateReportForm({ targetType: 'BAD', targetId: '', reasonCode: 'OTHER', detail: '' })).toMatchObject({ ok: false, field: 'target' });
    expect(parseEvidenceLines(`${'一'.repeat(500)}\n\n二`)).toEqual({ ok: true, items: ['一'.repeat(500), '二'] });
    expect(parseEvidenceLines('一\n'.repeat(11))).toMatchObject({ ok: false });
    expect(parseEvidenceLines('一'.repeat(501))).toMatchObject({ ok: false });
    expect(validateAppealForm(' 申诉说明 ', '引用一\n引用二')).toEqual({ ok: true, statement: '申诉说明', evidenceRefs: ['引用一', '引用二'] });
    expect(validateAppealForm('   ', '')).toMatchObject({ ok: false, field: 'statement' });
    expect(validateAppealForm('申', '一'.repeat(501))).toMatchObject({ ok: false, field: 'evidence' });
  });
  it('maps labels/scan wording without treating FLAGGED as punishment and only allows appeal from server state', () => {
    const view = toReportItemView(report);
    expect(view).toMatchObject({ targetTypeLabel: '消息', statusLabel: '待处理', scanLabel: '建议人工优先复核', handledAtText: '尚未处理' });
    expect(view.detailText).toContain('<b>x</b>');
    expect(view.scanHint).toContain('不代表违规结论或处罚');
    expect(toCaseItemView(caseView())).toMatchObject({ caseTypeLabel: '永久移除', caseStatusLabel: '生效中', listingStatusLabel: '已移除', canAppeal: true, latestAppeal: null });
    const pending = toCaseItemView(caseView({ latestAppeal: { id: 'a1', caseId: 'case-1', appellantUserId: 'u1', statement: '说明', evidenceRefs: [], status: 'SUBMITTED', scanStatus: 'PENDING', decisionNote: null, resultingStatus: null, createdAt: '2026-12-23T06:01:00.000Z', decidedAt: null, case: { id: 'case-1', caseType: 'PERMANENT_REMOVE', status: 'ACTIVE', reasonCode: 'PROHIBITED_BOOK', listingId: 'listing-1' }, listing: { id: 'listing-1', title: '被处置书目', status: 'REMOVED', priceCents: 2800, coverPlaceholder: 'cover_textbook' } } }));
    expect(pending.canAppeal).toBe(false);
    expect(pending.appealBlockedReason).toContain('未决申诉');
    expect(toCaseItemView(caseView({ status: 'REVOKED', revokedAt: '2026-12-23T08:00:00.000Z', restorationStatus: 'ON_SALE' }))).toMatchObject({ caseStatusLabel: '已撤销', restorationLabel: '恢复在售', canAppeal: false });
    expect(toAppealItemView({ id: 'a1', caseId: 'case-1', appellantUserId: 'u1', statement: '说明', evidenceRefs: [], status: 'REJECTED', scanStatus: 'PASSED', decisionNote: '材料不足', resultingStatus: null, createdAt: '2026-12-23T06:01:00.000Z', decidedAt: '2026-12-23T09:00:00.000Z', case: { id: 'case-1', caseType: 'PERMANENT_REMOVE', status: 'ACTIVE', reasonCode: 'PROHIBITED_BOOK', listingId: 'listing-1' }, listing: { id: 'listing-1', title: '被处置书目', status: 'REMOVED', priceCents: 2800, coverPlaceholder: 'cover_textbook' } })).toMatchObject({ statusLabel: '已驳回', isPending: false, decisionNote: '材料不足' });
  });
  it('persists report intent by owner, reuses key after rebuild, detects mismatch and clears on settle/session cleanup', () => {
    const store = storage();
    const a = createReportIntentManager({ ownerId: 'u1', storage: store, generateKey: () => 'key-u1' });
    const payload = { targetType: 'LISTING' as const, targetId: 'listing-1', reasonCode: 'FRAUD' as const, detail: ' 说明 ' };
    expect(a.prepare(payload).kind).toBe('new');
    const rebuilt = createReportIntentManager({ ownerId: 'u1', storage: store, generateKey: () => 'different-key' });
    expect(rebuilt.prepare({ ...payload, detail: '说明' })).toMatchObject({ kind: 'retry', intent: { key: 'key-u1', payload: { detail: '说明' } } });
    expect(rebuilt.prepare({ ...payload, detail: '改内容' }).kind).toBe('mismatch');
    const other = createReportIntentManager({ ownerId: 'u2', storage: store, generateKey: () => 'key-u2' });
    expect(other.prepare(payload).kind).toBe('new');
    expect(store.map.has(reportIntentStorageKey('u2'))).toBe(true);
    rebuilt.settle('another-key');
    expect(rebuilt.peek()?.key).toBe('key-u1');
    rebuilt.settle('key-u1');
    expect(rebuilt.peek()).toBeNull();
    store.map.set(reportIntentStorageKey('u1'), '{bad-json');
    expect(rebuilt.peek()).toBeNull();
    expect(store.map.has(reportIntentStorageKey('u1'))).toBe(false);
    createReportIntentManager({ ownerId: 'u2', storage: store }).prepare(payload);
    clearReportIntentForUser(store, 'u2');
    expect(store.map.has(reportIntentStorageKey('u2'))).toBe(false);
  });
  it('maps M4B errors with requestId', () => {
    expect(formatGovernanceError(new ApiError('x', 409, 'APPEAL_ALREADY_PENDING', 'req-1'))).toContain('参考编号：req-1');
  });
});

describe('M4B student API service', () => {
  it('uses real report/enforcement/appeal routes, idempotency header, trimmed bodies and meta.total', async () => {
    const calls: Array<{ method: string; url: string; headers: Record<string, string>; data?: Record<string, unknown> }> = [];
    const transport: ApiTransport = async (req) => {
      calls.push({ method: req.method, url: req.url, headers: req.headers, data: req.data as Record<string, unknown> | undefined });
      if (req.url.includes('/me/reports')) return { statusCode: 200, data: { data: { items: [report], nextCursor: null }, meta: { total: 7 } } };
      if (req.url.endsWith('/me/enforcement-cases')) return { statusCode: 200, data: { data: { items: [caseView()], nextCursor: null } } };
      if (req.url.includes('/me/appeals')) return { statusCode: 200, data: { data: { items: [], nextCursor: null } } };
      return { statusCode: 201, data: { data: { id: 'created' } } };
    };
    const store = storage(); store.set(SESSION_TOKEN_KEY, 'token-1');
    const api = createApiService(createApiClient({ baseUrl: 'http://api.test/api/v1', storage: store, transport }));
    await api.createReport({ targetType: 'MESSAGE', targetId: ' 123 ', reasonCode: 'FRAUD', detail: ' 说明 ' }, 'uuid-key');
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'http://api.test/api/v1/reports', data: { targetType: 'MESSAGE', targetId: '123', reasonCode: 'FRAUD', detail: '说明' } });
    expect(calls[0].headers['Idempotency-Key']).toBe('uuid-key');
    expect(calls[0].headers.Authorization).toBe('Bearer token-1');
    await expect(api.listMyReports()).resolves.toMatchObject({ total: 7, items: [{ id: 'report-1' }], nextCursor: null });
    await api.listMyEnforcementCases(undefined, 20, 'ACTIVE');
    expect(calls[2].url).toBe('http://api.test/api/v1/me/enforcement-cases?limit=20&status=ACTIVE');
    await api.getMyEnforcementCase('case-1');
    expect(calls[3]).toMatchObject({ method: 'GET', url: 'http://api.test/api/v1/me/enforcement-cases/case-1' });
    await api.createAppeal('case-1', { statement: ' 申诉 ', evidenceRefs: [] });
    expect(calls[4]).toMatchObject({ method: 'POST', url: 'http://api.test/api/v1/enforcement-cases/case-1/appeals', data: { statement: '申诉' } });
    expect(calls[4].data).not.toHaveProperty('evidenceRefs');
    await api.createAppeal('case-1', { statement: '申诉', evidenceRefs: ['引用'] });
    expect(calls[5].data).toEqual({ statement: '申诉', evidenceRefs: ['引用'] });
    await api.listMyAppeals();
    expect(calls[6].url).toContain('/me/appeals?limit=20');
  });
});
