import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicUser } from '../miniprogram/services/api-client';

interface BookingData {
  listingId: string;
  listingTitle: string;
  listingAvailable: boolean;
  unavailableNotice: string;
  readOnly: boolean;
  loading: boolean;
  loadError: string;
  ruleText: string;
  dates: Array<{ dateKey: string; slots: Array<{ start: string; rangeText: string }> }>;
  activeDate: string;
  activeSlots: Array<{ start: string; rangeText: string }>;
  slotCount: number;
  locations: Array<{ id: string; name: string }>;
  selectedSlotStart: string;
  selectedSlotText: string;
  selectedLocationId: string;
  selectedLocationName: string;
  note: string;
  noteLength: number;
  noteError: string;
  fieldError: string;
  feedback: string;
  feedbackKind: string;
  hasPending: boolean;
  foreignPending: boolean;
  submitting: boolean;
  canSubmit: boolean;
  safetyNotice: string;
}

interface BookingPageInstance {
  data: BookingData;
  setData(patch: Record<string, unknown>): void;
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  onHide(): void;
  onRetryTap(): Promise<void>;
  onDateTap(event: { currentTarget: { dataset: { date?: string } } }): void;
  onSlotTap(event: { currentTarget: { dataset: { start?: string } } }): void;
  onLocationTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onNoteInput(event: { detail: { value: string } }): void;
  onSubmitTap(): Promise<void>;
  onDiscardPendingTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: Record<string, unknown>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const buyer: PublicUser = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};
const listing = {
  id: 'listing-1', category: 'TEXTBOOK', title: '高等数学（第七版）上册',
  originalPriceCents: 6800, priceCents: 2800, conditionLevel: 'LIKE_NEW_90',
  conditionNote: '仅前两章少量铅笔标注，无缺页，封面九成新。', status: 'ON_SALE',
  firstPublishedAt: '2026-12-23T02:00:00.000Z', createdAt: '2026-12-23T02:00:00.000Z',
  updatedAt: '2026-12-23T02:00:00.000Z', coverPlaceholder: 'cover_textbook',
  seller: { id: 'seller-1', nickname: '林同学', avatarKey: 'avatar_leaf', verified: true, completedDeals: 0 },
};
const slots = [
  { start: '2026-12-24T11:00:00.000Z', end: '2026-12-24T11:30:00.000Z' },
  { start: '2026-12-24T11:30:00.000Z', end: '2026-12-24T12:00:00.000Z' },
  { start: '2026-12-25T11:00:00.000Z', end: '2026-12-25T11:30:00.000Z' },
];
const config = {
  bookingDays: 7, slotMinutes: 30, dayStart: '08:00', dayEnd: '22:00', pendingTtlHours: 24,
  timezone: 'Asia/Shanghai', generatedAt: '2026-12-23T06:00:00.000Z', slots,
};
const locations = {
  items: [
    { id: 'loc-1', name: '图书馆门口', enabled: true, sortOrder: 1 },
    { id: 'loc-2', name: '已停用地点', enabled: false, sortOrder: 2 },
    { id: 'loc-3', name: '教学楼大厅', enabled: true, sortOrder: 3 },
  ],
};
const reservationView = {
  id: 'reservation-1', listingId: 'listing-1', buyerId: 'buyer-1', sellerId: 'seller-1',
  status: 'PENDING_CONFIRMATION', slotStart: '2026-12-25T11:00:00.000Z', slotEnd: '2026-12-25T11:30:00.000Z',
  locationId: 'loc-3', locationNameSnapshot: '教学楼大厅', note: '请带上册',
  confirmationDeadline: '2026-12-24T10:00:00.000Z', respondedAt: null, completedAt: null,
  cancelledAt: null, cancelledBy: null, cancelReason: null, rejectReason: null,
  isOverdue: false, createdAt: '2026-12-23T06:00:00.000Z', updatedAt: '2026-12-23T06:00:00.000Z',
  listing: { id: 'listing-1', title: listing.title, priceCents: 2800, status: 'RESERVATION_PENDING', coverPlaceholder: 'cover_textbook' },
  counterpart: { id: 'seller-1', nickname: '林同学', avatarKey: 'avatar_leaf' },
  conversationId: 'conversation-new', canEnterConversation: true,
  actions: { canAccept: false, canReject: false, canCancel: true, canComplete: false },
};

let definition: Omit<BookingPageInstance, 'data' | 'setData'> & { data: BookingData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigation: string[];

function createPage(): BookingPageInstance {
  const page = Object.create(definition) as BookingPageInstance;
  page.data = { ...definition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  page.onLoad({ id: 'listing-1' });
  return page;
}
function replySupply(request: RequestOptions, currentListing: Record<string, unknown> = listing): boolean {
  if (request.url.endsWith('/me')) {
    request.success({ statusCode: 200, data: { data: buyer } });
  } else if (request.url.endsWith('/listings/listing-1') && request.method === 'GET') {
    request.success({ statusCode: 200, data: { data: currentListing } });
  } else if (request.url.endsWith('/config/booking')) {
    request.success({ statusCode: 200, data: { data: config } });
  } else if (request.url.endsWith('/locations')) {
    request.success({ statusCode: 200, data: { data: locations } });
  } else {
    return false;
  }
  return true;
}
const postsOf = () => requests.filter((request) => request.method === 'POST');
const pendingKey = 'shuxiang.reservation.pending.buyer-1';

async function selectValid(page: BookingPageInstance) {
  page.onDateTap({ currentTarget: { dataset: { date: page.data.dates[1].dateKey } } });
  page.onSlotTap({ currentTarget: { dataset: { start: '2026-12-25T11:00:00.000Z' } } });
  page.onLocationTap({ currentTarget: { dataset: { id: 'loc-3' } } });
  page.onNoteInput({ detail: { value: '请带上册' } });
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'buyer-token');
  requests = [];
  navigation = [];
  reply = (request) => { if (!replySupply(request)) throw new Error(`Unexpected ${request.method} ${request.url}`); };
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => { definition = value; };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => { requests.push(options); reply(options); },
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
    redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`),
  };
  await import('../miniprogram/pages/booking/index');
});

describe('M4A booking form page', () => {
  it('loads only server slots and enabled locations, validates selection, and posts only slotStart/locationId/note with UUID header', async () => {
    reply = (request) => {
      if (replySupply(request)) return;
      expect(request.method).toBe('POST');
      expect(request.url).toBe('http://127.0.0.1:3000/api/v1/listings/listing-1/reservations');
      expect(request.data).toEqual({ slotStart: '2026-12-25T11:00:00.000Z', locationId: 'loc-3', note: '请带上册' });
      expect(request.data).not.toHaveProperty('slotEnd');
      expect(request.data).not.toHaveProperty('durationMinutes');
      expect(request.header['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
      request.success({ statusCode: 201, data: { data: { reservation: reservationView, conversationId: 'conversation-new', cardEntryId: '1' } } });
    };
    const page = createPage();
    await page.onShow();
    expect(page.data).toMatchObject({
      listingAvailable: true,
      slotCount: 3,
      safetyNotice: '请在校内公共地点当面验书；确认书况无误后再付款。平台不收取任何费用，请勿提前转账或支付定金。',
      selectedSlotStart: '',
      selectedLocationId: '',
      canSubmit: false,
    });
    expect(page.data.locations.map((item) => item.id)).toEqual(['loc-1', 'loc-3']);
    await page.onSubmitTap();
    expect(page.data.fieldError).toContain('时段');
    expect(postsOf()).toHaveLength(0);

    await selectValid(page);
    expect(page.data).toMatchObject({ canSubmit: true, selectedSlotText: '2026-12-25 19:00–19:30', selectedLocationName: '教学楼大厅' });
    page.onNoteInput({ detail: { value: '📚'.repeat(101) } });
    expect(page.data).toMatchObject({ canSubmit: false });
    expect(page.data.noteError).toContain('100');
    await page.onSubmitTap();
    expect(postsOf()).toHaveLength(0);

    page.onNoteInput({ detail: { value: '  请带上册  ' } });
    await page.onSubmitTap();
    expect(postsOf()).toHaveLength(1);
    expect(storage.has(pendingKey)).toBe(false);
    expect(navigation).toEqual(['navigate:/pages/reservation-detail/index?id=reservation-1']);
  });

  it('persists uncertain timeout/503 intent and reuses the same key after rebuilding the page', async () => {
    const keys: string[] = [];
    let attempt = 0;
    reply = (request) => {
      if (replySupply(request)) return;
      keys.push(request.header['Idempotency-Key']);
      attempt += 1;
      if (attempt === 1) request.fail({ errMsg: 'request:fail timeout' });
      else if (attempt === 2) request.success({ statusCode: 503, data: { error: { code: 'CONTENT_SECURITY_UNAVAILABLE', message: '检测暂不可用', requestId: 'rid-503' } } });
      else request.success({ statusCode: 201, data: { data: { reservation: reservationView, conversationId: 'conversation-new', cardEntryId: '1' } } });
    };
    const first = createPage();
    await first.onShow();
    await selectValid(first);
    await first.onSubmitTap();
    expect(first.data).toMatchObject({ hasPending: true, canSubmit: true, submitting: false, feedbackKind: 'warning' });
    expect(first.data.feedback).toContain('预约信息已保留');
    expect(storage.has(pendingKey)).toBe(true);
    await first.onSubmitTap();
    expect(first.data.feedback).toContain('rid-503');
    expect(first.data.hasPending).toBe(true);
    expect(storage.has(pendingKey)).toBe(true);

    const rebuilt = createPage();
    await rebuilt.onShow();
    expect(rebuilt.data).toMatchObject({
      hasPending: true,
      selectedSlotStart: '2026-12-25T11:00:00.000Z',
      selectedLocationId: 'loc-3',
      note: '请带上册',
      canSubmit: true,
    });
    expect(rebuilt.data.feedback).toContain('同一提交标识');
    await rebuilt.onSubmitTap();
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    expect(storage.has(pendingKey)).toBe(false);
    expect(navigation).toEqual(['navigate:/pages/reservation-detail/index?id=reservation-1']);
  });

  it('rebuilds the reservation manager on retry after the initial session guard fails', async () => {
    let meAttempts = 0;
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        meAttempts += 1;
        if (meAttempts === 1) {
          request.fail({ errMsg: 'request:fail timeout' });
        } else {
          request.success({ statusCode: 200, data: { data: buyer } });
        }
        return;
      }
      if (replySupply(request)) return;
      expect(request.method).toBe('POST');
      request.success({
        statusCode: 201,
        data: { data: { reservation: reservationView, conversationId: 'conversation-new', cardEntryId: '1' } },
      });
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.loading).toBe(false);
    expect(page.data.loadError).not.toBe('');

    await page.onRetryTap();
    expect(meAttempts).toBe(2);
    expect(page.data.loadError).toBe('');
    await selectValid(page);
    await page.onSubmitTap();

    expect(postsOf()).toHaveLength(1);
    expect(page.data.feedback).not.toContain('重新进入预约页');
    expect(navigation).toEqual(['navigate:/pages/reservation-detail/index?id=reservation-1']);
  });

  it('handles 409 reservation conflict with explicit message, clears the key, and refreshes listing state', async () => {
    let listingReads = 0;
    reply = (request) => {
      if (request.method === 'GET' && request.url.endsWith('/listings/listing-1')) {
        listingReads += 1;
        const current = listingReads === 1 ? listing : { ...listing, status: 'RESERVATION_PENDING' };
        if (!replySupply(request, current)) throw new Error('supply');
        return;
      }
      if (replySupply(request)) return;
      request.success({ statusCode: 409, data: { error: { code: 'RESERVATION_CONFLICT', message: '已被预约', requestId: 'rid-conflict' } } });
    };
    const page = createPage();
    await page.onShow();
    await selectValid(page);
    await page.onSubmitTap();
    expect(page.data.feedback).toContain('手慢了，该书已被预约');
    expect(page.data.feedback).toContain('rid-conflict');
    expect(page.data).toMatchObject({ hasPending: false, listingAvailable: false, canSubmit: false });
    expect(page.data.unavailableNotice).toContain('预约中');
    expect(storage.has(pendingKey)).toBe(false);
    expect(listingReads).toBe(2);
    const count = postsOf().length;
    await page.onSubmitTap();
    expect(postsOf()).toHaveLength(count);
  });

  it('disables the stale form with a retry error when the post-conflict refresh also fails', async () => {
    let postAnswered = false;
    let failRefresh = false;
    reply = (request) => {
      if (request.method === 'POST') {
        postAnswered = true;
        failRefresh = true;
        request.success({ statusCode: 409, data: { error: { code: 'RESERVATION_CONFLICT', message: '已被预约', requestId: 'rid-conflict' } } });
        return;
      }
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: buyer } });
      } else if (failRefresh) {
        request.fail({ errMsg: 'request:fail timeout' });
      } else {
        replySupply(request);
      }
    };
    const page = createPage();
    await page.onShow();
    await selectValid(page);
    await page.onSubmitTap();
    expect(postAnswered).toBe(true);
    expect(page.data).toMatchObject({ hasPending: false, submitting: false, listingAvailable: false, canSubmit: false });
    expect(page.data.loadError).toContain('刷新失败');
    expect(page.data.feedback).toContain('rid-conflict');
    const posts = postsOf().length;
    await page.onSubmitTap();
    expect(postsOf()).toHaveLength(posts);
  });

  it('ignores old-generation supply responses after onHide', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (request.url.endsWith('/me')) request.success({ statusCode: 200, data: { data: buyer } });
      else pending.push(request);
    };
    const page = createPage();
    const showing = page.onShow();
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    page.onHide();
    for (const request of pending) {
      if (request.url.endsWith('/listings/listing-1')) request.success({ statusCode: 200, data: { data: listing } });
      else if (request.url.endsWith('/config/booking')) request.success({ statusCode: 200, data: { data: config } });
      else request.success({ statusCode: 200, data: { data: locations } });
    }
    await showing;
    expect(page.data).toMatchObject({ listingTitle: '', dates: [], locations: [], selectedSlotStart: '' });
  });
});
