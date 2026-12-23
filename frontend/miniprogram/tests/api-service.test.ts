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
  author: '同济大学数学系',
  originalPriceCents: 4600,
  priceCents: 1800,
  conditionLevel: 'LIKE_NEW_80',
  conditionNote: '封面有轻微使用痕迹，少量勾画，无缺页。',
};

function memoryStorage(): ApiStorage {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
  };
}

function setup() {
  const responseData = { data: { items: [], nextCursor: null } };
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
});
