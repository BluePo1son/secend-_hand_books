import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReservationView } from '../miniprogram/services/api';
import type { PublicUser } from '../miniprogram/services/api-client';

interface Item {
  id: string; statusLabel: string; isPending: boolean; isOverdue: boolean; overdueText: string;
  pendingCount?: number; canEnterConversation: boolean; conversationId: string | null;
  canAccept: boolean; canReject: boolean; canCancel: boolean; canComplete: boolean;
  counterpartName: string; listingTitle: string; slotRangeText: string; noteText: string;
  listingCover: string; listingFallbackCover: string;
}
interface ReservationsPageInstance {
  data: { role: 'buyer' | 'seller'; items: Item[]; loading: boolean; loadingMore: boolean; error: string;
    empty: boolean; pendingCount: number; readOnly: boolean; loadToken: number; actingId: string;
    actingAction: string; actionFeedback: string; actionFeedbackKind: string; nextCursor: string | null; hasMore: boolean;
    dialogVisible: boolean; dialogAction: string; dialogReservationId: string; dialogTitle: string; dialogMessage: string;
    dialogConfirmText: string; dialogReason: string; dialogReasonError: string };
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>; onHide(): void;
  onPullDownRefresh(): Promise<void>;
  onRoleTap(event: { currentTarget: { dataset: { role?: string } } }): Promise<void>;
  onEnterConversationTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onListingCoverError(event: { currentTarget: { dataset: { id?: string } } }): void;
  onActionTap(event: { currentTarget: { dataset: { id?: string; action?: string } } }): Promise<void>;
  onDialogReasonInput(event: { detail: { value: string } }): void;
  onDialogConfirmTap(): Promise<void>;
}
type RequestOptions = { url: string; method: string; header: Record<string, string>; data?: Record<string, unknown>; success(response: { statusCode: number; data: unknown }): void; fail(): void };
type ModalOptions = { title: string; content: string; editable?: boolean; success(result: { confirm: boolean; content?: string }): void };
const seller: PublicUser = { id: 'seller-1', nickname: '林同学', avatarKey: 'avatar_leaf', campusVerificationStatus: 'VERIFIED', status: 'ACTIVE' };
function makeReservation(id: string, overrides: Partial<ReservationView> = {}): ReservationView {
  return {
    id, listingId: 'listing-1', buyerId: 'buyer-1', sellerId: 'seller-1', status: 'PENDING_CONFIRMATION',
    slotStart: '2026-12-25T11:00:00.000Z', slotEnd: '2026-12-25T11:30:00.000Z', locationId: 'loc-1',
    locationNameSnapshot: '图书馆门口', note: '请带上册', confirmationDeadline: '2026-12-24T11:00:00.000Z',
    respondedAt: null, completedAt: null, cancelledAt: null, cancelledBy: null, cancelReason: null, rejectReason: null,
    isOverdue: false, createdAt: '2026-12-23T06:00:00.000Z', updatedAt: '2026-12-23T06:00:00.000Z',
    listing: { id: 'listing-1', title: '高等数学（第七版）上册', priceCents: 2800, status: 'RESERVATION_PENDING', coverPlaceholder: 'cover_textbook' },
    counterpart: { id: 'buyer-1', nickname: '陈同学', avatarKey: 'avatar_sun' }, conversationId: 'conversation-1',
    canEnterConversation: true, actions: { canAccept: true, canReject: true, canCancel: false, canComplete: false }, ...overrides,
  };
}
const overdueConfirmed = makeReservation('reservation-overdue', {
  status: 'CONFIRMED', isOverdue: true, slotStart: '2026-12-20T11:00:00.000Z', slotEnd: '2026-12-20T11:30:00.000Z',
  listing: { id: 'listing-1', title: '高等数学（第七版）上册', priceCents: 2800, status: 'RESERVED', coverPlaceholder: 'cover_textbook' },
  actions: { canAccept: false, canReject: false, canCancel: true, canComplete: true },
});
let definition: Omit<ReservationsPageInstance, 'data' | 'setData'> & { data: ReservationsPageInstance['data'] };
const storage = new Map<string, unknown>(); let requests: RequestOptions[]; let reply: (request: RequestOptions) => void;
let navigation: string[]; let modals: ModalOptions[];
function createPage(): ReservationsPageInstance {
  const page = Object.create(definition) as ReservationsPageInstance;
  page.data = { ...definition.data, items: [] };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}
const serveMe = (request: RequestOptions) => { if (request.url.endsWith('/me')) { request.success({ statusCode: 200, data: { data: seller } }); return true; } return false; };
const listReply = (items: ReservationView[], pendingCount: number, role: 'buyer' | 'seller') => ({ statusCode: 200, data: { data: { items, nextCursor: null }, meta: { role, pendingCount } } });
beforeEach(async () => {
  vi.resetModules(); storage.clear(); storage.set('shuxiang.session.token', 'seller-token');
  requests = []; navigation = []; modals = [];
  reply = () => { throw new Error('Unexpected request'); };
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => { definition = value; };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '', setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key), request: (options: RequestOptions) => { requests.push(options); reply(options); },
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`), redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`), stopPullDownRefresh: vi.fn(),
    showModal: (options: ModalOptions) => modals.push(options),
  };
  await import('../miniprogram/pages/reservations/index');
});
describe('M4A my reservations list', () => {
  it('loads buyer/seller views, shows seller pending count/overdue from server, and reuses conversationId', async () => {
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.includes('/me/reservations?role=buyer')) request.success(listReply([], 0, 'buyer'));
      else if (request.url.includes('/me/reservations?role=seller')) request.success(listReply([makeReservation('reservation-pending'), overdueConfirmed], 1, 'seller'));
      else throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    expect(page.data).toMatchObject({ role: 'buyer', pendingCount: 0, empty: true });
    await page.onRoleTap({ currentTarget: { dataset: { role: 'seller' } } });
    expect(page.data).toMatchObject({ role: 'seller', pendingCount: 1, empty: false, loading: false });
    expect(page.data.items.map((item) => item.id)).toEqual(['reservation-pending', 'reservation-overdue']);
    expect(page.data.items[0]).toMatchObject({ isPending: true, statusLabel: '待确认', canAccept: true, canReject: true });
    expect(page.data.items[1]).toMatchObject({ statusLabel: '待交易', isOverdue: true, overdueText: '已超过约定时间，待确认结果', canComplete: true, canCancel: true });
    page.onEnterConversationTap({ currentTarget: { dataset: { id: 'reservation-pending' } } });
    expect(navigation).toEqual(['navigate:/pages/chat/index?id=conversation-1']);
    expect(requests.filter((request) => request.url.includes('/conversations') && request.method === 'POST')).toEqual([]);
  });

  it('switches a reservation cover to the platform fallback after a runtime image error', async () => {
    const base = makeReservation('reservation-cover');
    const sellerCover = makeReservation('reservation-cover', {
      listing: {
        ...base.listing,
        coverSource: 'SELLER',
        coverImageKey: '/uploads/listings/seller-1/a.jpg',
      },
    });
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.includes('/me/reservations?role=buyer')) {
        request.success(listReply([sellerCover], 1, 'buyer'));
        return;
      }
      throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.items[0]).toMatchObject({
      listingCover: 'http://127.0.0.1:3000/uploads/listings/seller-1/a.jpg',
      listingFallbackCover: '/assets/covers/real_gaoshu.jpg',
    });

    page.onListingCoverError({ currentTarget: { dataset: { id: 'reservation-cover' } } });

    expect(page.data.items[0].listingCover).toBe('/assets/covers/real_gaoshu.jpg');
  });

  it('confirms permitted seller accept and reloads updated records', async () => {
    let accepted = false;
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.includes('/me/reservations?role=seller')) {
        request.success(listReply([accepted ? makeReservation('reservation-1', { status: 'CONFIRMED', listing: overdueConfirmed.listing, isOverdue: false, actions: { canAccept: false, canReject: false, canCancel: true, canComplete: true } }) : makeReservation('reservation-1')], accepted ? 0 : 1, 'seller'));
      } else if (request.url.endsWith('/reservations/reservation-1/accept')) {
        expect(request.method).toBe('POST'); expect(request.data).toBeUndefined(); accepted = true;
        request.success({ statusCode: 200, data: { data: makeReservation('reservation-1', { status: 'CONFIRMED', isOverdue: false }) } });
      } else throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    await page.onRoleTap({ currentTarget: { dataset: { role: 'seller' } } });
    const acting = page.onActionTap({ currentTarget: { dataset: { id: 'reservation-1', action: 'accept' } } });
    await vi.waitFor(() => expect(modals).toHaveLength(1));
    modals[0].success({ confirm: true });
    await acting;
    expect(requests.some((r) => r.method === 'POST' && r.url.endsWith('/reservations/reservation-1/accept'))).toBe(true);
    expect(page.data).toMatchObject({ pendingCount: 0, actingId: '', actionFeedbackKind: 'success' });
    expect(page.data.actionFeedback).toContain('待交易');
    expect(page.data.items[0].statusLabel).toBe('待交易');
  });

  it('blocks actions not granted by server and ignores responses after onHide', async () => {
    let pendingList: RequestOptions | undefined;
    reply = (request) => {
      if (serveMe(request)) return;
      if (pendingList === undefined) { pendingList = request; return; }
      throw new Error('Unexpected');
    };
    const page = createPage();
    const showing = page.onShow();
    await vi.waitFor(() => expect(pendingList).toBeDefined());
    page.onHide();
    pendingList?.success(listReply([makeReservation('hidden-late')], 5, 'buyer'));
    await showing;
    expect(page.data).toMatchObject({ items: [], pendingCount: 0 });
    page.setData({ items: [{ ...makeReservation('view-only'), canAccept: false, canReject: false, canCancel: false, canComplete: false }] as never[] });
    await page.onActionTap({ currentTarget: { dataset: { id: 'view-only', action: 'accept' } } });
    expect(modals).toEqual([]);
    expect(page.data.actionFeedback).toContain('不允许');
  });

  it('does not let pull-to-refresh invalidate an in-flight action and leave the list stuck acting', async () => {
    let acceptRequest: RequestOptions | undefined;
    let accepted = false;
    const pending = makeReservation('reservation-1');
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.includes('/me/reservations?role=seller')) {
        request.success(listReply([accepted
          ? makeReservation('reservation-1', { status: 'CONFIRMED', listing: overdueConfirmed.listing, actions: { canAccept: false, canReject: false, canCancel: true, canComplete: true } })
          : pending], accepted ? 0 : 1, 'seller'));
      } else if (request.url.endsWith('/reservations/reservation-1/accept')) {
        acceptRequest = request;
      } else throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    await page.onRoleTap({ currentTarget: { dataset: { role: 'seller' } } });
    const acting = page.onActionTap({ currentTarget: { dataset: { id: 'reservation-1', action: 'accept' } } });
    await vi.waitFor(() => expect(modals).toHaveLength(1));
    modals[0].success({ confirm: true });
    await vi.waitFor(() => expect(acceptRequest).toBeDefined());
    expect(page.data).toMatchObject({ actingId: 'reservation-1', actingAction: 'accept' });

    const listCallsBefore = requests.filter((request) => request.url.includes('/me/reservations')).length;
    await page.onPullDownRefresh();
    expect(requests.filter((request) => request.url.includes('/me/reservations')).length).toBe(listCallsBefore);
    expect(page.data).toMatchObject({ actingId: 'reservation-1', actingAction: 'accept' });

    accepted = true;
    acceptRequest?.success({ statusCode: 200, data: { data: makeReservation('reservation-1', { status: 'CONFIRMED', isOverdue: false }) } });
    await acting;
    expect(page.data).toMatchObject({ actingId: '', actingAction: '', pendingCount: 0, actionFeedbackKind: 'success' });
    expect(page.data.items[0].statusLabel).toBe('待交易');
  });

  it('renders the full reject explanation in the in-page dialog, validates reason length, and submits the trimmed reason', async () => {
    let rejected = false;
    let rejectRequest: RequestOptions | undefined;
    reply = (request) => {
      if (serveMe(request)) return;
      if (request.url.includes('/me/reservations?role=seller')) {
        const current = rejected
          ? makeReservation('reservation-1', { status: 'REJECTED', rejectReason: '时间不合适', actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false } })
          : makeReservation('reservation-1');
        request.success(listReply([current], rejected ? 0 : 1, 'seller'));
      } else if (request.url.endsWith('/reservations/reservation-1/reject')) {
        rejectRequest = request;
        rejected = true;
        request.success({ statusCode: 200, data: { data: makeReservation('reservation-1', { status: 'REJECTED', rejectReason: '时间不合适', actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false } }) } });
      } else throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    await page.onRoleTap({ currentTarget: { dataset: { role: 'seller' } } });
    await page.onActionTap({ currentTarget: { dataset: { id: 'reservation-1', action: 'reject' } } });
    expect(modals).toHaveLength(0);
    expect(page.data).toMatchObject({
      dialogVisible: true,
      dialogAction: 'reject',
      dialogReservationId: 'reservation-1',
      dialogTitle: '拒绝预约',
      dialogMessage: '拒绝后本次申请结束，书目恢复在售。可填写拒绝原因（0–100 字）。',
      dialogConfirmText: '拒绝',
    });

    page.onDialogReasonInput({ detail: { value: '因'.repeat(101) } });
    await page.onDialogConfirmTap();
    expect(page.data.dialogVisible).toBe(true);
    expect(page.data.dialogReasonError).toContain('最多 100');
    expect(rejectRequest).toBeUndefined();

    page.onDialogReasonInput({ detail: { value: '  时间不合适  ' } });
    await page.onDialogConfirmTap();
    expect(rejectRequest?.data).toEqual({ reason: '时间不合适' });
    expect(page.data).toMatchObject({ dialogVisible: false, pendingCount: 0, actingId: '', actionFeedbackKind: 'success' });
    expect(page.data.items[0].statusLabel).toBe('已拒绝');
  });
});
