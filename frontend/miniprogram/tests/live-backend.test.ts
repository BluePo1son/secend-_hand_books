import { describe, expect, it } from 'vitest';
import {
  SESSION_TOKEN_KEY,
  createApiClient,
  type ApiStorage,
  type ApiTransport,
} from '../miniprogram/services/api-client';
import { createApiService, type ListingInput } from '../miniprogram/services/api';
import {
  createPublishIntentManager,
  generateUuidV4,
} from '../miniprogram/services/idempotency';

const runtime = globalThis as unknown as {
  process?: { env?: Record<string, string | undefined> };
  fetch: (
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string },
  ) => Promise<{ status: number; text(): Promise<string> }>;
};
const enabled = runtime.process?.env?.LIVE_BACKEND === '1';

function memoryStorage(): ApiStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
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
    // Keep non-JSON bodies as text so the client can surface INVALID_RESPONSE style errors.
  }
  return { statusCode: response.status, data };
};

/**
 * Optional live integration against the local M2 backend. Normal CI/unit runs skip this suite.
 * Run with LIVE_BACKEND=1; it creates one local demo listing and leaves it DELISTED for cleanup.
 */
describe.skipIf(!enabled)('live M2 backend through the miniprogram API service', () => {
  it('publishes, edits, delists and relists the same real listing with an idempotency key', async () => {
    const storage = memoryStorage();
    const client = createApiClient({
      baseUrl: 'http://127.0.0.1:3000/api/v1',
      storage,
      transport: liveTransport,
    });
    const api = createApiService(client);
    const suffix = Date.now().toString().slice(-6);
    const input: ListingInput = {
      category: 'REFERENCE',
      title: `联调演示工具书 ${suffix}`,
      originalPriceCents: 6800,
      priceCents: 2800,
      conditionLevel: 'LIKE_NEW_90',
      conditionNote: '本地真实后端联调样书：封面轻微使用痕迹，内页完整，无缺页。',
      imageKeys: ['/uploads/listings/live-backend-test.jpg'],
    };

    const login = await api.loginWithWechatCode('demo-buyer');
    const intent = createPublishIntentManager({
      storage,
      ownerId: login.user.id,
      generateKey: generateUuidV4,
    });
    expect(storage.values.has(SESSION_TOKEN_KEY)).toBe(true);
    const methods: string[] = [];
    const recordingTransport: ApiTransport = async (request) => {
      methods.push(request.method);
      return liveTransport(request);
    };
    const liveClient = createApiClient({
      baseUrl: 'http://127.0.0.1:3000/api/v1',
      storage,
      transport: recordingTransport,
    });
    const recordingApi = createApiService(liveClient);
    try {
      const prepared = intent.prepare(input);
      expect(prepared.kind).toBe('new');
      const rebuilt = createPublishIntentManager({
        storage,
        ownerId: login.user.id,
      });
      const resumed = rebuilt.prepare(input);
      expect(resumed).toMatchObject({
        kind: 'retry',
        intent: { key: prepared.intent.key },
      });
      const created = await recordingApi.createListing(
        resumed.intent.payload,
        resumed.intent.key,
      );
      rebuilt.settle();
      intent.settle();
      expect(created).toMatchObject({
        title: input.title,
        status: 'ON_SALE',
        category: 'REFERENCE',
        priceCents: 2800,
        originalPriceCents: 6800,
      });
      const firstPublishedAt = created.firstPublishedAt;

      const publicFirst = await recordingApi.listListings({ category: 'REFERENCE', limit: 20 });
      expect(publicFirst.items[0].id).toBe(created.id);
      expect((await recordingApi.getListing(created.id)).conditionNote).toBe(input.conditionNote);

      const updated = await recordingApi.updateListing(created.id, {
        title: `${input.title}（已编辑）`,
        priceCents: 2600,
      });
      expect(updated).toMatchObject({
        id: created.id,
        title: `${input.title}（已编辑）`,
        priceCents: 2600,
        status: 'ON_SALE',
        firstPublishedAt,
      });
      expect(methods).toContain('PUT');
      expect(methods).not.toContain('PATCH');

      const delisted = await recordingApi.delistListing(created.id);
      expect(delisted).toMatchObject({ id: created.id, status: 'DELISTED', firstPublishedAt });
      const publicWhileDelisted = await recordingApi.listListings({ category: 'REFERENCE', limit: 50 });
      expect(publicWhileDelisted.items.some((item) => item.id === created.id)).toBe(false);

      const relisted = await recordingApi.relistListing(created.id);
      expect(relisted).toMatchObject({ id: created.id, status: 'ON_SALE', firstPublishedAt });
      const mine = await recordingApi.listMyListings(undefined, 50);
      expect(mine.items.some((item) => item.id === created.id && item.status === 'ON_SALE')).toBe(
        true,
      );

      // Leave the public demo catalog clean; the local test record remains in My Listings.
      await recordingApi.delistListing(created.id);
    } finally {
      await recordingApi.logout();
      expect(storage.values.has(SESSION_TOKEN_KEY)).toBe(false);
    }
  }, 30000);
});
