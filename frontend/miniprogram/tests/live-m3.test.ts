import { describe, expect, it } from 'vitest';
import {
  SESSION_TOKEN_KEY,
  ApiError,
  createApiClient,
  type ApiStorage,
  type ApiTransport,
} from '../miniprogram/services/api-client';
import { createApiService, type Listing } from '../miniprogram/services/api';
import { generateUuidV4 } from '../miniprogram/services/idempotency';
import { normalizeSearchQuery } from '../miniprogram/utils/search';

const runtime = globalThis as unknown as {
  process?: { env?: Record<string, string | undefined> };
  fetch: (
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string },
  ) => Promise<{ status: number; text(): Promise<string> }>;
};
const env = runtime.process?.env;
const enabled = env?.LIVE_M3 === '1';
const baseUrl = (env?.LIVE_M3_API_BASE ?? 'http://127.0.0.1:3000/api/v1').replace(/\/+$/, '');
const inviteCode = env?.LIVE_INVITE_CODE ?? 'SHUXIANG-DEMO-2026';

function memoryStorage(): ApiStorage {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
  };
}

const liveTransport: ApiTransport = async (request) => {
  const response = await runtime.fetch(request.url, {
    method: request.method,
    headers: request.headers,
    ...(request.data !== undefined ? { body: JSON.stringify(request.data) } : {}),
  });
  const text = await response.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    // Keep non-JSON bodies for the client error mapper.
  }
  return { statusCode: response.status, data };
};

function createSession() {
  const storage = memoryStorage();
  const client = createApiClient({ baseUrl, storage, transport: liveTransport });
  return { api: createApiService(client), storage };
}

/**
 * Optional real M3 integration against localhost:3000. Normal unit runs skip this suite.
 * It creates two throwaway verified students, two listings and one test conversation,
 * then delists the listings so nothing created by the test remains in the public catalog.
 */
describe.skipIf(!enabled)('live M3 search, conversations and messages', () => {
  it('exercises real title search, draft reuse, two-party messaging, idempotency, read cursors and read-only history', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const buyer = createSession();
    const seller = createSession();
    const createdListings: Listing[] = [];
    try {
      await buyer.api.loginWithWechatCode(`m3-live-buyer-${suffix}`);
      await buyer.api.redeemInviteCode(inviteCode);
      const buyerUser = await buyer.api.getMe();
      expect(buyerUser.campusVerificationStatus).toBe('VERIFIED');

      await seller.api.loginWithWechatCode(`m3-live-seller-${suffix}`);
      await seller.api.redeemInviteCode(inviteCode);
      const sellerUser = await seller.api.getMe();
      expect(sellerUser.campusVerificationStatus).toBe('VERIFIED');
      expect(buyer.storage.get(SESSION_TOKEN_KEY)).toBeTruthy();
      expect(seller.storage.get(SESSION_TOKEN_KEY)).toBeTruthy();

      const prefix = `M3联调分页 ${suffix}`;
      const author = `M3联调作者 ${suffix}`;
      for (const label of ['甲', '乙']) {
        const listing = await seller.api.createListing(
          {
            category: 'REFERENCE',
            title: `${prefix} ${label}`,
            author,
            originalPriceCents: 5200,
            priceCents: 2600,
            conditionLevel: 'LIKE_NEW_90',
            conditionNote: 'M3真实联调测试书：封面轻微使用痕迹，内页完整无缺页。',
          },
          generateUuidV4(),
        );
        createdListings.push(listing);
      }

      const firstPage = await buyer.api.searchListings(normalizeSearchQuery(prefix), undefined, 1);
      expect(firstPage.items).toHaveLength(1);
      expect(firstPage.nextCursor).not.toBeNull();
      const secondPage = await buyer.api.searchListings(
        normalizeSearchQuery(prefix),
        firstPage.nextCursor ?? undefined,
        1,
      );
      expect(secondPage.items).toHaveLength(1);
      expect(secondPage.nextCursor).toBeNull();
      expect(secondPage.items[0].id).not.toBe(firstPage.items[0].id);
      expect((await buyer.api.searchListings(normalizeSearchQuery(author))).items).toEqual([]);
      expect(
        (await buyer.api.searchListings(normalizeSearchQuery(`不存在的M3书名-${suffix}`))).items,
      ).toEqual([]);

      const listing = createdListings[0];
      const draft = await buyer.api.openConversation(listing.id);
      expect(draft).toMatchObject({
        listingId: listing.id,
        buyerId: buyerUser.id,
        sellerId: sellerUser.id,
        isDraft: true,
        lastEntryId: null,
        unreadCount: 0,
      });
      const reused = await buyer.api.openConversation(listing.id);
      expect(reused.id).toBe(draft.id);
      expect(reused.isDraft).toBe(true);

      const firstMessage = await buyer.api.sendMessage(
        draft.id,
        '同学你好，这本书还在吗？',
        generateUuidV4(),
      );
      const sellerInbox = await seller.api.listConversations();
      const sellerConversation = sellerInbox.items.find((item) => item.id === draft.id);
      expect(sellerConversation).toMatchObject({
        unreadCount: 1,
        counterpart: { nickname: buyerUser.nickname },
        listing: { title: listing.title },
      });
      expect(sellerInbox.totalUnread).toBe(1);

      const sellerHistory = await seller.api.listConversationEntries(draft.id, '0', 100);
      expect(sellerHistory.items.map((entry) => entry.id)).toEqual([firstMessage.id]);
      expect(sellerHistory.nextAfterId).toBe(firstMessage.id);
      expect(sellerHistory.hasMore).toBe(false);
      expect(sellerHistory.conversation.listing.status).toBe('ON_SALE');

      const sellerRead = await seller.api.markConversationRead(draft.id, firstMessage.id);
      expect(sellerRead.unreadCount).toBe(0);
      expect((await seller.api.listConversations()).totalUnread).toBe(0);

      const reply = await seller.api.sendMessage(
        draft.id,
        '在的，可以约图书馆门口看看。',
        generateUuidV4(),
      );
      const buyerInbox = await buyer.api.listConversations();
      const buyerConversation = buyerInbox.items.find((item) => item.id === draft.id);
      expect(buyerConversation?.unreadCount).toBe(1);
      expect(buyerInbox.totalUnread).toBe(1);
      const incremental = await buyer.api.listConversationEntries(draft.id, firstMessage.id, 100);
      expect(incremental.items.map((entry) => entry.id)).toEqual([reply.id]);

      const buyerRead = await buyer.api.markConversationRead(draft.id, reply.id);
      expect(buyerRead.unreadCount).toBe(0);
      expect((await buyer.api.listConversations()).totalUnread).toBe(0);
      const staleRead = await buyer.api.markConversationRead(draft.id, firstMessage.id);
      expect(staleRead.lastReadEntryId).toBe(reply.id);

      const stableClientId = generateUuidV4();
      const retryBody = '还能便宜一点吗？';
      const sent = await buyer.api.sendMessage(draft.id, retryBody, stableClientId);
      const replayed = await buyer.api.sendMessage(draft.id, retryBody, stableClientId);
      expect(replayed.id).toBe(sent.id);
      const afterRetry = await buyer.api.listConversationEntries(draft.id, '0', 100);
      expect(
        afterRetry.items.filter((entry) => entry.clientMessageId === stableClientId),
      ).toHaveLength(1);
      expect(afterRetry.items).toHaveLength(3);
      expect((await seller.api.listConversations()).totalUnread).toBe(1);

      await seller.api.delistListing(listing.id);
      const afterDelist = await buyer.api.listConversations();
      expect(afterDelist.items.find((item) => item.id === draft.id)?.listing.status).toBe(
        'DELISTED',
      );
      const sendError = await buyer.api
        .sendMessage(draft.id, '下架后不应发送成功', generateUuidV4())
        .catch((caught: unknown) => caught);
      expect(sendError).toBeInstanceOf(ApiError);
      expect(sendError).toMatchObject({ status: 409, code: 'CONVERSATION_READ_ONLY' });
      const readonlyHistory = await buyer.api.listConversationEntries(draft.id, '0', 100);
      expect(readonlyHistory.items).toHaveLength(3);
      expect(readonlyHistory.conversation.listing.status).toBe('DELISTED');
    } finally {
      for (const listing of createdListings) {
        try {
          await seller.api.delistListing(listing.id);
        } catch {
          // Best-effort cleanup of test listings; final assertions are already recorded.
        }
      }
      for (const session of [buyer, seller]) {
        try {
          await session.api.logout();
        } catch {
          // Preserve the original test outcome.
        }
      }
    }
  }, 30000);
});
