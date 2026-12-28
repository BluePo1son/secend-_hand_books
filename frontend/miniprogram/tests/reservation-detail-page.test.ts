import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReservationView } from '../miniprogram/services/api';
import type { PublicUser } from '../miniprogram/services/api-client';

interface DetailItem { id: string; statusLabel: string; statusHint: string; canAccept: boolean; canReject: boolean; canCancel: boolean; canComplete: boolean; canEnterConversation: boolean; conversationId: string | null; reasonLabel: string; reasonText: string; isOverdue: boolean; overdueText: string; listingCover: string; listingFallbackCover: string; }
interface DetailPageInstance {
  data: { id: string; loading: boolean; error: string; item: DetailItem | null; readOnly: boolean; actingAction: string; feedback: string; feedbackKind: string; dialogVisible: boolean; dialogAction: string; dialogTitle: string; dialogMessage: string; dialogConfirmText: string; dialogReason: string; dialogReasonError: string };
  setData(patch: Record<string, unknown>): void;
  onLoad(options: { id?: string }): void; onShow(): Promise<void>;
  onHide(): void;
  onListingCoverError(): void;
  onActionTap(event: { currentTarget: { dataset: { action?: string } } }): Promise<void>;
  onDialogReasonInput(event: { detail: { value: string } }): void;
	onEnterConversationTap(): void;
  onDialogConfirmTap(): Promise<void>;
}
type RequestOptions = { url: string; method: string; header: Record<string, string>; data?: Record<string, unknown>; success(response: { statusCode: number; data: unknown }): void; fail(): void };
type ModalOptions = { editable?: boolean; success(result: { confirm: boolean; content?: string }): void };
const seller: PublicUser = { id: 'seller-1', nickname: '林同学', avatarKey: 'avatar_leaf', campusVerificationStatus: 'VERIFIED', status: 'ACTIVE' };
function reservation(overrides: Partial<ReservationView> = {}): ReservationView {
  return {
    id: 'reservation-1', listingId: 'listing-1', buyerId: 'buyer-1', sellerId: 'seller-1', status: 'CONFIRMED',
    slotStart: '2026-12-24T11:00:00.000Z', slotEnd: '2026-12-24T11:30:00.000Z', locationId: 'loc-1',
    locationNameSnapshot: '图书馆门口', note: '请带上册', confirmationDeadline: '2026-12-24T11:00:00.000Z',
    respondedAt: '2026-12-23T07:00:00.000Z', completedAt: null, cancelledAt: null, cancelledBy: null, cancelReason: null, rejectReason: null,
    isOverdue: false, createdAt: '2026-12-23T06:00:00.000Z', updatedAt: '2026-12-23T07:00:00.000Z',
    listing: { id: 'listing-1', title: '高等数学（第七版）上册', priceCents: 2800, status: 'RESERVED', coverPlaceholder: 'cover_textbook' },
    counterpart: { id: 'buyer-1', nickname: '陈同学', avatarKey: 'avatar_sun' }, conversationId: 'conversation-1', canEnterConversation: true,
    actions: { canAccept: false, canReject: false, canCancel: true, canComplete: true }, ...overrides,
  };
}
let definition: Omit<DetailPageInstance, 'data' | 'setData'> & { data: DetailPageInstance['data'] };
const storage = new Map<string, unknown>(); let requests: RequestOptions[]; let reply: (request: RequestOptions) => void; let navigation: string[]; let modals: ModalOptions[];
function createPage(): DetailPageInstance {
  const page = Object.create(definition) as DetailPageInstance;
  page.data = { ...definition.data, item: null };
  page.setData = (patch) => Object.assign(page.data, patch);
  page.onLoad({ id: 'reservation-1' });
  return page;
}
const serveMe = (request: RequestOptions) => { if (request.url.endsWith('/me')) { request.success({ statusCode: 200, data: { data: seller } }); return true; } return false; };
beforeEach(async () => {
  vi.resetModules(); storage.clear(); storage.set('shuxiang.session.token', 'seller-token'); requests = []; navigation = []; modals = [];
  reply = () => { throw new Error('Unexpected'); };
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => { definition = value; };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '', setStorageSync: (key: string, value: unknown) => storage.set(key, value), removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => { requests.push(options); reply(options); },
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`), redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`), showModal: (options: ModalOptions) => modals.push(options),
  };
  await import('../miniprogram/pages/reservation-detail/index');
});
describe('M4A reservation detail actions', () => {
  it('switches the reservation detail cover to the platform fallback on runtime image error', async () => {
    const base = reservation();
    const current = reservation({
      listing: {
        ...base.listing,
        coverSource: 'SELLER',
        coverImageKey: '/uploads/listings/seller-1/a.jpg',
      },
    });
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.endsWith('/reservations/reservation-1') && request.method === 'GET') {
        request.success({ statusCode: 200, data: { data: current } });
        return;
      }
      throw new Error(`Unexpected ${request.method} ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.item).toMatchObject({
      listingCover: 'http://127.0.0.1:3000/uploads/listings/seller-1/a.jpg',
      listingFallbackCover: '/assets/covers/real_gaoshu.jpg',
    });

    page.onListingCoverError();

    expect(page.data.item?.listingCover).toBe('/assets/covers/real_gaoshu.jpg');
  });

  it('requires confirmation and optional reason for cancel, displays updated state, and hides completed actions', async () => {
    let current = reservation();
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.endsWith('/reservations/reservation-1') && request.method === 'GET') request.success({ statusCode: 200, data: { data: current } });
      else if (request.url.endsWith('/reservations/reservation-1/cancel')) {
        current = reservation({ status: 'CANCELLED', cancelledAt: '2026-12-23T08:00:00.000Z', cancelledBy: 'SELLER', cancelReason: '临时有事', actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false } });
        request.success({ statusCode: 200, data: { data: current } });
      } else throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.item).toMatchObject({ statusLabel: '待交易', canCancel: true, canComplete: true, conversationId: 'conversation-1' });
    await page.onActionTap({ currentTarget: { dataset: { action: 'cancel' } } });
    expect(page.data).toMatchObject({
      dialogVisible: true,
      dialogAction: 'cancel',
      dialogTitle: '取消预约',
      dialogMessage: '取消后预约结束，书目按服务端状态恢复在售。可填写取消原因（0–100 字）。',
    });
    page.onDialogReasonInput({ detail: { value: '因'.repeat(101) } });
    await page.onDialogConfirmTap();
    expect(page.data.dialogVisible).toBe(true);
    expect(page.data.dialogReasonError).toContain('最多 100');
    expect(requests.filter((r) => r.method === 'POST' && r.url.endsWith('/cancel'))).toHaveLength(0);

    page.onDialogReasonInput({ detail: { value: '  临时有事  ' } });
    await page.onDialogConfirmTap();
    const cancelReq = requests.find((r) => r.method === 'POST' && r.url.endsWith('/cancel'));
    expect(cancelReq?.data).toEqual({ reason: '临时有事' });
    expect(page.data.item).toMatchObject({ statusLabel: '已取消', reasonLabel: '取消原因', reasonText: '临时有事', canCancel: false, canComplete: false });
    expect(page.data.feedbackKind).toBe('success');
    await page.onActionTap({ currentTarget: { dataset: { action: 'complete' } } });
    expect(modals).toHaveLength(0);
    expect(page.data.feedback).toContain('不允许');
  });

  it('completes only from server permissions, keeps conversation id, and handles 401/banned errors', async () => {
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.endsWith('/reservations/reservation-1') && request.method === 'GET') request.success({ statusCode: 200, data: { data: reservation() } });
      else if (request.url.endsWith('/reservations/reservation-1/complete')) request.success({ statusCode: 200, data: { data: reservation({ status: 'COMPLETED', completedAt: '2026-12-23T09:00:00.000Z', listing: { ...reservation().listing, status: 'SOLD' }, actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false } }) } });
      else if (request.url.endsWith('/reservations/reservation-1/accept')) request.success({ statusCode: 403, data: { error: { code: 'ACCOUNT_BANNED', message: '封禁', requestId: 'rid-ban' } } });
      else throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    page.onEnterConversationTap();
    expect(navigation).toEqual(['navigate:/pages/chat/index?id=conversation-1']);
    await page.onActionTap({ currentTarget: { dataset: { action: 'accept' } } });
    expect(page.data.feedback).toContain('不允许');
    const completing = page.onActionTap({ currentTarget: { dataset: { action: 'complete' } } });
    await vi.waitFor(() => expect(modals).toHaveLength(1));
    modals[0].success({ confirm: true });
    await completing;
    expect(page.data.item).toMatchObject({ statusLabel: '已完成', canCancel: false, canComplete: false, conversationId: 'conversation-1' });
    expect(page.data.feedbackKind).toBe('success');

    const bannedPage = createPage();
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.endsWith('/reservations/reservation-1') && request.method === 'GET') request.success({ statusCode: 200, data: { data: reservation({ status: 'PENDING_CONFIRMATION', actions: { canAccept: true, canReject: true, canCancel: false, canComplete: false } }) } });
      else if (request.url.endsWith('/reservations/reservation-1/accept')) request.success({ statusCode: 403, data: { error: { code: 'ACCOUNT_BANNED', message: '封禁', requestId: 'rid-ban' } } });
      else throw new Error(`Unexpected ${request.url}`);
    };
    await bannedPage.onShow();
    const bannedActing = bannedPage.onActionTap({ currentTarget: { dataset: { action: 'accept' } } });
    await vi.waitFor(() => expect(modals).toHaveLength(2));
    modals[1].success({ confirm: true });
    await bannedActing;
    expect(bannedPage.data).toMatchObject({ readOnly: true, feedbackKind: 'error' });
    expect(bannedPage.data.feedback).toContain('rid-ban');

    const other = createPage();
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.endsWith('/reservations/reservation-1') && request.method === 'GET') request.success({ statusCode: 401, data: { error: { code: 'AUTH_INVALID_SESSION', message: '失效', requestId: 'rid-auth' } } });
      else throw new Error(`Unexpected ${request.url}`);
    };
    await other.onShow();
    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(navigation).toContain('reLaunch:/pages/index/index');
  });

  it('clears an in-flight action when hidden and restores usable buttons after returning', async () => {
    let pendingComplete: RequestOptions | undefined;
    let completed = false;
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.endsWith('/reservations/reservation-1') && request.method === 'GET') {
        request.success({ statusCode: 200, data: { data: completed
          ? reservation({ status: 'COMPLETED', completedAt: '2026-12-23T09:00:00.000Z', listing: { ...reservation().listing, status: 'SOLD' }, actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false } })
          : reservation() } });
      } else if (request.url.endsWith('/reservations/reservation-1/complete')) {
        pendingComplete = request;
      } else throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    const completing = page.onActionTap({ currentTarget: { dataset: { action: 'complete' } } });
    await vi.waitFor(() => expect(modals).toHaveLength(1));
    modals[0].success({ confirm: true });
    await vi.waitFor(() => expect(pendingComplete).toBeDefined());
    expect(page.data.actingAction).toBe('complete');

    page.onHide();
    expect(page.data.actingAction).toBe('');
    completed = true;
    pendingComplete?.success({ statusCode: 200, data: { data: reservation({ status: 'COMPLETED', listing: { ...reservation().listing, status: 'SOLD' }, actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false } }) } });
    await completing;
    await page.onShow();
    expect(page.data).toMatchObject({ actingAction: '', item: { statusLabel: '已完成', canCancel: false, canComplete: false } });
    expect(page.data.feedback).not.toContain('正在处理');
  });
});
