import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnforcementCaseView } from '../miniprogram/services/api';
import type { PublicUser } from '../miniprogram/services/api-client';

type RequestOptions = { url: string; method: string; header: Record<string, string>; data?: Record<string, unknown>; success(r: { statusCode: number; data: unknown }): void; fail(e?: unknown): void };
const storage = new Map<string, unknown>();
const active: PublicUser = { id: 'buyer-1', nickname: '陈同学', avatarKey: 'avatar_sun', campusVerificationStatus: 'VERIFIED', status: 'ACTIVE' };
const banned: PublicUser = { ...active, id: 'seller-1', nickname: '林同学', status: 'BANNED' };
let requests: RequestOptions[];
let reply: (req: RequestOptions) => void;
let nav: string[];
function setup(wx: Record<string, unknown>) { (globalThis as Record<string, unknown>).wx = wx; }
beforeEach(() => { vi.resetModules(); storage.clear(); storage.set('shuxiang.session.token', 'token-1'); requests = []; nav = []; });
describe('M4B report page controller', () => {
  let reportDefinition: any;
  async function load(targetId = 'listing-1', targetType = 'LISTING') {
    (globalThis as Record<string, unknown>).Page = (v: unknown) => { reportDefinition = v; };
    setup({
      getStorageSync: (k: string) => storage.get(k) ?? '', setStorageSync: (k: string, v: unknown) => storage.set(k, v), removeStorageSync: (k: string) => storage.delete(k),
      request: (o: RequestOptions) => { requests.push(o); reply(o); }, reLaunch: ({ url }: { url: string }) => nav.push(`reLaunch:${url}`), redirectTo: ({ url }: { url: string }) => nav.push(`redirect:${url}`), navigateTo: ({ url }: { url: string }) => nav.push(`navigate:${url}`),
    });
    await import('../miniprogram/pages/report/index');
    const page = Object.create(reportDefinition) as any;
    page.data = { ...reportDefinition.data, reasons: [...reportDefinition.data.reasons] };
    page.setData = (patch: Record<string, unknown>) => Object.assign(page.data, patch);
    page.onLoad({ targetType, targetId });
    return page;
  }
  it('submits reason/detail with UUID header and never sends slot/extra fields; shows accepted report id', async () => {
    reply = (req) => {
      if (req.url.endsWith('/me')) req.success({ statusCode: 200, data: { data: active } });
      else {
        expect(req.method).toBe('POST');
        expect(req.url).toBe('http://127.0.0.1:3000/api/v1/reports');
        expect(req.data).toEqual({ targetType: 'LISTING', targetId: 'listing-1', reasonCode: 'FRAUD', detail: '疑似诈骗 https://example.invalid' });
        expect(req.header['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
        req.success({ statusCode: 201, data: { data: { id: 'report-new', status: 'OPEN', scanStatus: 'PENDING' } } });
      }
    };
    const page = await load(); await page.onShow();
    expect(page.data.canSubmit).toBe(false);
    page.onReasonTap({ currentTarget: { dataset: { code: 'FRAUD' } } });
    page.onDetailInput({ detail: { value: '  疑似诈骗 https://example.invalid  ' } });
    expect(page.data).toMatchObject({ canSubmit: true, detailLength: 28 });
    await page.onSubmitTap();
    expect(page.data).toMatchObject({ submittedId: 'report-new', hasPending: false, feedbackKind: 'success', submitting: false });
    expect(page.data.feedback).toContain('受理编号：report-new');
    expect(storage.has('shuxiang.report.pending.buyer-1')).toBe(false);
    expect(page.data.canSubmit).toBe(false);
    await page.onSubmitTap();
    expect(requests.filter((request) => request.method === 'POST')).toHaveLength(1);
  });
  it('retains pending key/draft on network failure and reuses same key after rebuilding page', async () => {
    const keys: string[] = []; let posts = 0;
    reply = (req) => {
      if (req.url.endsWith('/me')) req.success({ statusCode: 200, data: { data: active } });
      else { keys.push(req.header['Idempotency-Key']); posts += 1; if (posts === 1) req.fail({ errMsg: 'timeout' }); else req.success({ statusCode: 201, data: { data: { id: 'report-retry', status: 'OPEN', scanStatus: 'PENDING' } } }); }
    };
    const first = await load(); await first.onShow();
    first.onReasonTap({ currentTarget: { dataset: { code: 'HARASSMENT' } } }); first.onDetailInput({ detail: { value: '说明' } });
    await first.onSubmitTap();
    expect(first.data).toMatchObject({ hasPending: true, feedbackKind: 'warning' });
    expect(storage.has('shuxiang.report.pending.buyer-1')).toBe(true);
    const rebuilt = await load(); await rebuilt.onShow();
    expect(rebuilt.data).toMatchObject({ hasPending: true, reasonCode: 'HARASSMENT', detail: '说明', canSubmit: true });
    await rebuilt.onSubmitTap();
    expect(keys).toHaveLength(2); expect(new Set(keys).size).toBe(1);
    expect(storage.has('shuxiang.report.pending.buyer-1')).toBe(false);
  });
  it('offers explicit retry at the original target or discard from a different target pending screen', async () => {
    reply = (req) => {
      if (req.url.endsWith('/me')) req.success({ statusCode: 200, data: { data: active } });
      else req.fail({ errMsg: 'timeout' });
    };
    const first = await load(); await first.onShow();
    first.onReasonTap({ currentTarget: { dataset: { code: 'FRAUD' } } });
    first.onDetailInput({ detail: { value: '待确认' } });
    await first.onSubmitTap();
    expect(storage.has('shuxiang.report.pending.buyer-1')).toBe(true);

    const second = await load('listing-2'); await second.onShow();
    expect(second.data).toMatchObject({ foreignPending: true, hasPending: false, canSubmit: false });
    expect(second.data.pendingTargetLabel).toContain('listing-1');
    second.onRetryPendingTap();
    expect(nav[nav.length - 1]).toBe('redirect:/pages/report/index?targetType=LISTING&targetId=listing-1');
    second.onDiscardPendingTap();
    expect(storage.has('shuxiang.report.pending.buyer-1')).toBe(false);
    expect(second.data).toMatchObject({ foreignPending: false, canSubmit: false, pendingTargetLabel: '' });
    second.onReasonTap({ currentTarget: { dataset: { code: 'OTHER' } } });
    second.onDetailInput({ detail: { value: '当前书目说明' } });
    expect(second.data.canSubmit).toBe(true);
  });
});
describe('M4B enforcement/ban page controller', () => {
  async function loadBanned(caseReply: () => unknown) {
    let definition: any;
    (globalThis as Record<string, unknown>).Page = (v: unknown) => { definition = v; };
    reply = (req) => {
      if (req.url.endsWith('/me')) req.success({ statusCode: 200, data: { data: banned } });
      else if (req.url.includes('/me/enforcement-cases/case-1') && req.method === 'GET') req.success({ statusCode: 200, data: { data: caseReply() } });
      else if (req.url.endsWith('/appeals')) req.success({ statusCode: 201, data: { data: { id: 'appeal-1', caseId: 'case-1', status: 'SUBMITTED', scanStatus: 'PENDING', evidenceRefs: ['课程书单'], statement: '补充材料', decisionNote: null, resultingStatus: null } } });
      else throw new Error(`Unexpected ${req.method} ${req.url}`);
    };
    setup({
      getStorageSync: (k: string) => storage.get(k) ?? '', setStorageSync: (k: string, v: unknown) => storage.set(k, v), removeStorageSync: (k: string) => storage.delete(k),
      request: (o: RequestOptions) => { requests.push(o); reply(o); }, reLaunch: ({ url }: { url: string }) => nav.push(`reLaunch:${url}`), redirectTo: ({ url }: { url: string }) => nav.push(`redirect:${url}`), navigateTo: ({ url }: { url: string }) => nav.push(`navigate:${url}`),
    });
    await import('../miniprogram/pages/enforcement/index');
    const page = Object.create(definition) as any;
    page.data = { ...definition.data, items: [] };
    page.setData = (patch: Record<string, unknown>) => Object.assign(page.data, patch);
    page.onLoad({ id: 'case-1' });
    return page;
  }
  const baseCase = (): EnforcementCaseView => ({ id: 'case-1', listingId: 'listing-1', caseType: 'PERMANENT_REMOVE', status: 'ACTIVE', reasonCode: 'PROHIBITED_BOOK', reasonDetail: '具体原因', ruleBasis: '规则依据', evidenceRefs: ['只读文本引用'], previousListingStatus: 'ON_SALE', createdAt: '2026-12-23T06:00:00Z', revokedAt: null, restorationStatus: null, listing: { id: 'listing-1', title: '被处置书', priceCents: 2800, status: 'REMOVED', coverPlaceholder: 'cover_textbook' }, latestAppeal: null });
  async function loadListingList(pages: Array<{ items: EnforcementCaseView[]; nextCursor: string | null }>) {
    let definition: any;
    let listCalls = 0;
    (globalThis as Record<string, unknown>).Page = (value: unknown) => { definition = value; };
    reply = (req) => {
      if (req.url.endsWith('/me')) {
        req.success({ statusCode: 200, data: { data: active } });
      } else if (req.method === 'GET' && req.url.includes('/me/enforcement-cases?')) {
        listCalls += 1;
        const page = pages[listCalls - 1];
        if (!page) throw new Error(`Unexpected enforcement list call ${listCalls}: ${req.url}`);
        if (listCalls > 1) expect(req.url).toContain(`cursor=cursor-${listCalls}`);
        req.success({ statusCode: 200, data: { data: page } });
      } else {
        throw new Error(`Unexpected ${req.method} ${req.url}`);
      }
    };
    setup({
      getStorageSync: (k: string) => storage.get(k) ?? '', setStorageSync: (k: string, v: unknown) => storage.set(k, v), removeStorageSync: (k: string) => storage.delete(k),
      request: (o: RequestOptions) => { requests.push(o); reply(o); }, reLaunch: ({ url }: { url: string }) => nav.push(`reLaunch:${url}`), redirectTo: ({ url }: { url: string }) => nav.push(`redirect:${url}`), navigateTo: ({ url }: { url: string }) => nav.push(`navigate:${url}`),
    });
    await import('../miniprogram/pages/enforcement/index');
    const page = Object.create(definition) as any;
    page.data = { ...definition.data, items: [] };
    page.setData = (patch: Record<string, unknown>) => Object.assign(page.data, patch);
    page.onLoad({ listingId: 'listing-target' });
    return { page, calls: () => listCalls };
  }
  it('auto-locates a listing case beyond the first page and stops once found', async () => {
    const { page, calls } = await loadListingList([
      { items: [{ ...baseCase(), id: 'case-1', listingId: 'listing-old' }], nextCursor: 'cursor-2' },
      { items: [{ ...baseCase(), id: 'case-2', listingId: 'listing-other' }], nextCursor: 'cursor-3' },
      { items: [{ ...baseCase(), id: 'case-target', listingId: 'listing-target' }], nextCursor: 'cursor-4' },
    ]);
    await page.onShow();

    expect(calls()).toBe(3);
    expect(page.data.items.map((item: { id: string }) => item.id)).toEqual(['case-1', 'case-2', 'case-target']);
    expect(page.data).toMatchObject({ nextCursor: 'cursor-4', hasMore: true, loading: false, loadingMore: false });
    expect(nav).toEqual(['navigate:/pages/enforcement/index?id=case-target']);
  });
  it('stops auto-locating after all pages are exhausted without navigating', async () => {
    const { page, calls } = await loadListingList([
      { items: [{ ...baseCase(), id: 'case-1', listingId: 'listing-old' }], nextCursor: 'cursor-2' },
      { items: [{ ...baseCase(), id: 'case-2', listingId: 'listing-other' }], nextCursor: null },
    ]);
    await page.onShow();

    expect(calls()).toBe(2);
    expect(page.data.items.map((item: { id: string }) => item.id)).toEqual(['case-1', 'case-2']);
    expect(page.data).toMatchObject({ nextCursor: null, hasMore: false, loading: false, loadingMore: false });
    expect(nav).toEqual([]);
  });
  it('lets BANNED verified seller read record and submit appeal; keeps disposition active and blocks duplicate while pending', async () => {
    const page = await loadBanned(baseCase); await page.onShow();
    expect(page.data).toMatchObject({ banned: true, error: '', loading: false });
    expect(page.data.item).toMatchObject({ caseTypeLabel: '永久移除', canAppeal: true, listingStatusLabel: '已移除', evidenceRefs: ['只读文本引用'] });
    page.onStatementInput({ detail: { value: ' 补充材料 ' } }); page.onEvidenceInput({ detail: { value: ' 课程书单 ' } });
    await page.onSubmitAppeal();
    const post = requests.find((r) => r.method === 'POST');
    expect(post?.url).toBe('http://127.0.0.1:3000/api/v1/enforcement-cases/case-1/appeals');
    expect(post?.data).toEqual({ statement: '补充材料', evidenceRefs: ['课程书单'] });
    expect(page.data.item).toMatchObject({ caseStatusLabel: '生效中', canAppeal: false, latestAppeal: { id: 'appeal-1', statusLabel: '已提交', scanLabel: '待扫描' } });
    expect(page.data.feedbackKind).toBe('success');
    expect(page.data.feedback).toContain('处置继续生效');
    expect(page.data.appealStatement).toBe('');
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1);
    await page.onSubmitAppeal();
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1);
    expect(page.data.feedbackKind).toBe('error');
  });
  it('validates Unicode evidence bounds locally and does not POST invalid appeal', async () => {
    const page = await loadBanned(baseCase); await page.onShow();
    page.onStatementInput({ detail: { value: '说明' } }); page.onEvidenceInput({ detail: { value: '一'.repeat(501) } });
    await page.onSubmitAppeal();
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(0);
    expect(page.data.evidenceError).toContain('500');
    expect(page.data.feedbackKind).toBe('error');
  });
});
