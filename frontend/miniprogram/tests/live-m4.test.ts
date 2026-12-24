import { describe, expect, it } from 'vitest';
import {
  SESSION_TOKEN_KEY,
  ApiError,
  createApiClient,
  type ApiStorage,
  type ApiTransport,
} from '../miniprogram/services/api-client';
import { createApiService } from '../miniprogram/services/api';
import { generateUuidV4 } from '../miniprogram/services/idempotency';
import { toReservationViewItem } from '../miniprogram/utils/reservation';

const runtime = globalThis as unknown as {
  process?: { env?: Record<string, string | undefined> };
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; text(): Promise<string> }>;
};
const env = runtime.process?.env;
const enabled = env?.LIVE_M4 === '1';
const baseUrl = (env?.LIVE_M4_API_BASE ?? 'http://127.0.0.1:3000/api/v1').replace(/\/+$/, '');
const inviteCode = env?.LIVE_INVITE_CODE ?? 'SHUXIANG-DEMO-2026';

function memoryStorage(): ApiStorage {
  const values = new Map<string, string>();
  return { get: (key) => values.get(key) ?? null, set: (key, value) => void values.set(key, value), remove: (key) => void values.delete(key) };
}
const liveTransport: ApiTransport = async (request) => {
  const response = await runtime.fetch(request.url, {
    method: request.method,
    headers: request.headers,
    ...(request.data !== undefined ? { body: JSON.stringify(request.data) } : {}),
  });
  const text = await response.text();
  let data: unknown = text;
  try { data = text ? JSON.parse(text) : undefined; } catch { /* keep raw */ }
  return { statusCode: response.status, data };
};
function createSession() {
  const storage = memoryStorage();
  const client = createApiClient({ baseUrl, storage, transport: liveTransport });
  return { api: createApiService(client), storage };
}

/**
 * Optional real M4A integration against localhost:3000. Creates two throwaway verified users,
 * one listing and reservations through the real API. The final happy-path listing is COMPLETED/SOLD
 * (not public); a second probe reservation is rejected and its listing returns ON_SALE (remains in
 * local dev data, titled "M4A联调..." for explicit identification). No database rows are edited directly.
 */
describe.skipIf(!enabled)('live M4A reservations', () => {
  it('creates a direct reservation with one conversation/card, replays idempotently, accepts and completes, and enforces terminal state', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const buyer = createSession();
    const seller = createSession();
    try {
      await buyer.api.loginWithWechatCode(`m4-live-buyer-${suffix}`);
      await buyer.api.redeemInviteCode(inviteCode);
      const buyerUser = await buyer.api.getMe();
      await seller.api.loginWithWechatCode(`m4-live-seller-${suffix}`);
      await seller.api.redeemInviteCode(inviteCode);
      const sellerUser = await seller.api.getMe();
      expect(buyerUser.campusVerificationStatus).toBe('VERIFIED');
      expect(sellerUser.campusVerificationStatus).toBe('VERIFIED');
      expect(buyer.storage.get(SESSION_TOKEN_KEY)).toBeTruthy();

      const createListing = async (label: string) => {
        const listing = await seller.api.createListing({
          category: 'REFERENCE',
          title: `M4A联调预约 ${suffix} ${label}`,
          originalPriceCents: 5200,
          priceCents: 2600,
          conditionLevel: 'LIKE_NEW_90',
          conditionNote: 'M4A真实预约联调测试书：封面轻微使用痕迹，内页完整无缺页。',
          imageKeys: ['/uploads/listings/live-m4-test.jpg'],
        }, generateUuidV4());
        return listing;
      };
      const listing = await createListing('主流程');
      const config = await buyer.api.getBookingConfig();
      expect(config.timezone).toBe('Asia/Shanghai');
      expect(config.slots.length).toBeGreaterThan(0);
      const slot = config.slots[config.slots.length - 1];
      expect(new Date(slot.end).getTime()).toBeGreaterThan(Date.now());
      const locations = await buyer.api.listBookingLocations();
      expect(locations.length).toBeGreaterThan(0);
      const location = locations[0];
      const idempotencyKey = generateUuidV4();
      const input = { slotStart: slot.start, locationId: location.id, note: '请带上册，图书馆门口见' };

      const created = await buyer.api.createReservation(listing.id, input, idempotencyKey);
      expect(created.reservation).toMatchObject({
        listingId: listing.id,
        buyerId: buyerUser.id,
        sellerId: sellerUser.id,
        status: 'PENDING_CONFIRMATION',
        slotStart: slot.start,
        slotEnd: slot.end,
        locationNameSnapshot: location.name,
        isOverdue: false,
        actions: { canAccept: false, canReject: false, canCancel: true, canComplete: false },
      });
      expect(created.conversationId).toBe(created.reservation.conversationId);
      expect(created.cardEntryId).toMatch(/^\d+$/);

      const replay = await buyer.api.createReservation(listing.id, input, idempotencyKey);
      expect(replay.reservation.id).toBe(created.reservation.id);
      expect(replay.conversationId).toBe(created.conversationId);
      expect(replay.cardEntryId).toBe(created.cardEntryId);
      const keyConflict = await buyer.api
        .createReservation(listing.id, { ...input, note: '相同幂等键但不同载荷' }, idempotencyKey)
        .catch((error: unknown) => error);
      expect(keyConflict).toBeInstanceOf(ApiError);
      expect(keyConflict).toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });

      const pendingListing = await buyer.api.getListing(listing.id);
      expect(pendingListing.status).toBe('RESERVATION_PENDING');
      const sellerInbox = await seller.api.listConversations();
      const sellerConversation = sellerInbox.items.find((item) => item.id === created.conversationId);
      expect(sellerConversation).toBeDefined();
      expect(sellerConversation?.unreadCount).toBeGreaterThanOrEqual(1);
      const sellerEntries = await seller.api.listConversationEntries(created.conversationId, '0', 100);
      const card = sellerEntries.items.find((entry) => entry.id === created.cardEntryId);
      expect(card).toMatchObject({
        kind: 'RESERVATION_CARD',
        reservationId: created.reservation.id,
        actorUserId: buyerUser.id,
        cardSnapshot: { slotStart: slot.start, slotEnd: slot.end, locationName: location.name, status: 'PENDING_CONFIRMATION' },
      });
      const reply = await seller.api.sendMessage(created.conversationId, '可以，按约定时间地点见面。', generateUuidV4());
      expect(reply.kind).toBe('TEXT');

      const sellerList = await seller.api.listMyReservations('seller', undefined, 20);
      const sellerItem = sellerList.items.find((item) => item.id === created.reservation.id);
      expect(sellerList.pendingCount).toBeGreaterThanOrEqual(1);
      expect(sellerList.items[0].id).toBe(created.reservation.id);
      expect(sellerItem).toMatchObject({
        status: 'PENDING_CONFIRMATION',
        actions: { canAccept: true, canReject: true, canCancel: false, canComplete: false },
        conversationId: created.conversationId,
        canEnterConversation: true,
      });
      const accepted = await seller.api.acceptReservation(created.reservation.id);
      expect(accepted).toMatchObject({
        status: 'CONFIRMED',
        listing: { status: 'RESERVED' },
        isOverdue: false,
        actions: { canAccept: false, canReject: false, canCancel: true, canComplete: true },
      });
      expect(toReservationViewItem(accepted).overdueText).toBe('');
      const buyerDetail = await buyer.api.getReservation(created.reservation.id);
      expect(buyerDetail.actions).toEqual({ canAccept: false, canReject: false, canCancel: true, canComplete: false });
      const completed = await seller.api.completeReservation(created.reservation.id);
      expect(completed).toMatchObject({
        status: 'COMPLETED',
        listing: { status: 'SOLD' },
        actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false },
      });
      expect(completed.completedAt).toBeTruthy();
      const sellerPublic = await buyer.api.getListing(listing.id);
      expect(sellerPublic.status).toBe('SOLD');
      expect(sellerPublic.seller.completedDeals).toBeGreaterThanOrEqual(1);
      const cancelAfterDone = await buyer.api.cancelReservation(created.reservation.id, '完成后尝试取消').catch((error: unknown) => error);
      expect(cancelAfterDone).toBeInstanceOf(ApiError);
      expect(cancelAfterDone).toMatchObject({ status: 409, code: 'INVALID_STATE_TRANSITION' });
      expect((await buyer.api.getReservation(created.reservation.id)).status).toBe('COMPLETED');

      const secondListing = await createListing('拒绝分支');
      const second = await buyer.api.createReservation(secondListing.id, { slotStart: slot.start, locationId: location.id }, generateUuidV4());
      const rejected = await seller.api.rejectReservation(second.reservation.id, '本次时段不方便');
      expect(rejected).toMatchObject({
        status: 'REJECTED',
        rejectReason: '本次时段不方便',
        actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false },
      });
      expect((await buyer.api.getListing(secondListing.id)).status).toBe('ON_SALE');
    } finally {
      for (const session of [buyer, seller]) {
        try { await session.api.logout(); } catch { /* best-effort */ }
      }
    }
  }, 30000);
});
