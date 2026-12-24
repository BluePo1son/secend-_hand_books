import { describe, expect, it, vi } from 'vitest';
import {
  createApiClient,
  type ApiStorage,
  type TransportRequest,
  type TransportResponse,
} from '../miniprogram/services/api-client';
import { createApiService, type ListingInput } from '../miniprogram/services/api';

const baseUrl = 'http://api.test/api/v1';
const listing: ListingInput = {
  category: 'TEXTBOOK',
  title: '线性代数（第六版）',
  originalPriceCents: 4600,
  priceCents: 1800,
  conditionLevel: 'LIKE_NEW_80',
  conditionNote: '封面有轻微使用痕迹，少量勾画，无缺页。',
  imageKeys: ['/uploads/listings/seller-1/a.jpg'],
};

function memoryStorage(): ApiStorage {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
  };
}

function setup(responseData: unknown = { data: { items: [], nextCursor: null } }) {
  const transport = vi.fn(
    async (request: TransportRequest): Promise<TransportResponse> => {
      void request;
      return {
        statusCode: 200,
        data: responseData,
      };
    },
  );
  const storage = memoryStorage();
  storage.set('shuxiang.session.token', 'bearer-test');
  const client = createApiClient({ baseUrl, transport, storage });
  return { api: createApiService(client), transport };
}

describe('miniprogram domain API service', () => {
  it('calls verification endpoints with the stored bearer token', async () => {
    const { api, transport } = setup();
    await api.getVerificationStatus();
    await api.redeemInviteCode('  INVITE-1  ');
    await api.submitVerification('  在校学生说明  ');

    expect(transport.mock.calls.map(([request]) => request.url)).toEqual([
      `${baseUrl}/verification/status`,
      `${baseUrl}/verification/invite-codes/redeem`,
      `${baseUrl}/verification/submissions`,
    ]);
    expect(transport.mock.calls[0][0]).toMatchObject({
      method: 'GET',
      headers: { Authorization: 'Bearer bearer-test' },
    });
    expect(transport.mock.calls[1][0]).toMatchObject({
      method: 'POST',
      data: { code: 'INVITE-1' },
    });
    expect(transport.mock.calls[2][0]).toMatchObject({
      method: 'POST',
      data: { statement: '在校学生说明' },
    });
  });

  it('builds category/cursor queries without interpreting the opaque cursor', async () => {
    const { api, transport } = setup();
    await api.listListings({ category: 'EXAM_PREP', cursor: 'opaque/+cursor==', limit: 20 });
    await api.getListing('id with/slash');
    await api.listMyListings('next==', 20);

    expect(transport.mock.calls.map(([request]) => request.url)).toEqual([
      `${baseUrl}/listings?category=EXAM_PREP&cursor=opaque%2F%2Bcursor%3D%3D&limit=20`,
      `${baseUrl}/listings/id%20with%2Fslash`,
      `${baseUrl}/me/listings?cursor=next%3D%3D&limit=20`,
    ]);
  });

  it('sends publish idempotency in the header and never in the request body', async () => {
    const { api, transport } = setup();
    await api.createListing(listing, '7f4a2b8e-20a0-4a5c-8a11-8d1eaf8e2f01');

    const request = transport.mock.calls[0][0];
    expect(request).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/listings`,
      headers: {
        Authorization: 'Bearer bearer-test',
        'Idempotency-Key': '7f4a2b8e-20a0-4a5c-8a11-8d1eaf8e2f01',
      },
      data: listing,
    });
    expect(request.data).not.toHaveProperty('Idempotency-Key');
    expect(request.data).not.toHaveProperty('idempotencyKey');
  });

  it('uses PUT for edits and body-less POST for delist/relist', async () => {
    const { api, transport } = setup();
    await api.updateListing('listing-1', { title: '新书名' });
    await api.delistListing('listing-1');
    await api.relistListing('listing-1');

    expect(transport.mock.calls[0][0]).toMatchObject({
      method: 'PUT',
      url: `${baseUrl}/listings/listing-1`,
      data: { title: '新书名' },
    });
    expect(transport.mock.calls[1][0]).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/listings/listing-1/delist`,
    });
    expect(transport.mock.calls[1][0]).not.toHaveProperty('data');
    expect(transport.mock.calls[2][0]).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/listings/listing-1/relist`,
    });
  });

  it('calls M3 title search with the original normalized query and opaque cursor', async () => {
    const { api, transport } = setup();
    await api.searchListings('线性 代数', 'opaque+/==', 20);

    expect(transport.mock.calls[0][0]).toMatchObject({
      method: 'GET',
      url: `${baseUrl}/search?q=%E7%BA%BF%E6%80%A7%20%E4%BB%A3%E6%95%B0&cursor=opaque%2B%2F%3D%3D&limit=20`,
      headers: { Authorization: 'Bearer bearer-test' },
    });
  });

  it('opens a draft conversation with body-less POST and lists conversations with meta.totalUnread', async () => {
    const { api, transport } = setup();
    const listSetup = setup({
      data: { items: [{ id: 'conversation-1' }], nextCursor: 'next-page' },
      meta: { totalUnread: 9 },
    });

    await api.openConversation('listing with/slash');
    expect(transport.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/listings/listing%20with%2Fslash/conversations`,
      headers: { Authorization: 'Bearer bearer-test' },
    });
    expect(transport.mock.calls[0][0]).not.toHaveProperty('data');

    await expect(listSetup.api.listConversations('cursor+/==', 20)).resolves.toEqual({
      items: [{ id: 'conversation-1' }],
      nextCursor: 'next-page',
      totalUnread: 9,
    });
    expect(listSetup.transport.mock.calls[0][0].url).toBe(
      `${baseUrl}/conversations?cursor=cursor%2B%2F%3D%3D&limit=20`,
    );
  });

  it('keeps decimal entry ids as strings for entries, send and read endpoints', async () => {
    const bigId = '9007199254740993';
    const entriesSetup = setup({
      data: {
        items: [
          {
            id: bigId,
            kind: 'TEXT',
            actorUserId: 'buyer-1',
            body: '你好',
            clientMessageId: 'client-1',
            reservationId: null,
            cardSnapshot: null,
            createdAt: '2026-12-23T02:00:00.000Z',
          },
        ],
        nextAfterId: bigId,
        hasMore: false,
      },
      meta: { conversation: { id: 'conversation-1' } },
    });
    const entries = await entriesSetup.api.listConversationEntries('conversation-1', '12', 100);
    expect(entries.items[0].id).toBe(bigId);
    expect(entries.nextAfterId).toBe(bigId);
    expect(entries.conversation.id).toBe('conversation-1');
    expect(entriesSetup.transport.mock.calls[0][0]).toMatchObject({
      method: 'GET',
      url: `${baseUrl}/conversations/conversation-1/entries?afterId=12&limit=100`,
    });

    const writeSetup = setup();
    await writeSetup.api.sendMessage('conversation-1', '  你好 📚  ', 'client-uuid-1');
    await writeSetup.api.markConversationRead('conversation-1', bigId);
    expect(writeSetup.transport.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/conversations/conversation-1/messages`,
      data: { body: '你好 📚', clientMessageId: 'client-uuid-1' },
    });
    expect(writeSetup.transport.mock.calls[1][0]).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/conversations/conversation-1/read`,
      data: { lastReadEntryId: bigId },
    });
  });

  it('calls M4A booking/location/reservation endpoints with server slotStart only and Idempotency-Key', async () => {
    const { api, transport } = setup();
    const listSetup = setup({
      data: { items: [], nextCursor: 'next-res' },
      meta: { role: 'seller', pendingCount: 3 },
    });
    const locationsSetup = setup({
      data: {
        items: [
          { id: 'loc-1', name: '图书馆门口', enabled: true, sortOrder: 1 },
          { id: 'loc-2', name: '已停用地点', enabled: false, sortOrder: 2 },
        ],
      },
    });

    await api.getBookingConfig();
    expect(transport.mock.calls[0][0]).toMatchObject({
      method: 'GET',
      url: `${baseUrl}/config/booking`,
      headers: { Authorization: 'Bearer bearer-test' },
    });
    await expect(locationsSetup.api.listBookingLocations()).resolves.toHaveLength(1);
    expect(locationsSetup.transport.mock.calls[0][0].url).toBe(`${baseUrl}/locations`);

    await api.createReservation(
      'listing-1',
      { slotStart: '2026-12-24T11:00:00.000Z', locationId: 'loc-1', note: '  请带上册  ' },
      'reservation-uuid-key',
    );
    expect(transport.mock.calls[1][0]).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/listings/listing-1/reservations`,
      headers: { Authorization: 'Bearer bearer-test', 'Idempotency-Key': 'reservation-uuid-key' },
      data: { slotStart: '2026-12-24T11:00:00.000Z', locationId: 'loc-1', note: '请带上册' },
    });
    expect(transport.mock.calls[1][0].data).not.toHaveProperty('slotEnd');
    expect(transport.mock.calls[1][0].data).not.toHaveProperty('durationMinutes');

    await expect(listSetup.api.listMyReservations('seller', 'cursor+/==', 20)).resolves.toMatchObject({
      nextCursor: 'next-res',
      role: 'seller',
      pendingCount: 3,
    });
    expect(listSetup.transport.mock.calls[0][0].url).toBe(
      `${baseUrl}/me/reservations?role=seller&cursor=cursor%2B%2F%3D%3D&limit=20`,
    );
    await api.getReservation('reservation-1');
    await api.acceptReservation('reservation-1');
    await api.rejectReservation('reservation-1', '  时间不合适  ');
    await api.cancelReservation('reservation-1', '   ');
    await api.completeReservation('reservation-1');
    const writes = transport.mock.calls.slice(2).map((call) => call[0]);
    expect(writes.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${baseUrl}/reservations/reservation-1`,
      `POST ${baseUrl}/reservations/reservation-1/accept`,
      `POST ${baseUrl}/reservations/reservation-1/reject`,
      `POST ${baseUrl}/reservations/reservation-1/cancel`,
      `POST ${baseUrl}/reservations/reservation-1/complete`,
    ]);
    expect(writes[1]).not.toHaveProperty('data');
    expect(writes[2].data).toEqual({ reason: '时间不合适' });
    expect(writes[3]).not.toHaveProperty('data');
    expect(writes[4]).not.toHaveProperty('data');
    expect(writes.every((call) => (call.method as string) !== 'PATCH')).toBe(true);
  });
});
