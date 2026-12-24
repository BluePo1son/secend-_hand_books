import { describe, expect, it } from 'vitest';
import type { ApiStorage } from '../miniprogram/services/api-client';
import type { ListingInput } from '../miniprogram/services/api';
import {
  clearPublishIntentForUser,
  createPublishIntentManager,
  generateUuidV4,
} from '../miniprogram/services/idempotency';

const payload: ListingInput = {
  category: 'TEXTBOOK',
  title: '线性代数（第六版）',
  originalPriceCents: 4600,
  priceCents: 1800,
  conditionLevel: 'LIKE_NEW_80',
  conditionNote: '封面有轻微使用痕迹，少量勾画，无缺页。',
  imageKeys: ['/uploads/listings/seller-1/a.jpg'],
};

function memoryStorage(): ApiStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
  };
}

describe('publish idempotency key lifecycle', () => {
  it('generates RFC 4122 version-4 UUIDs', () => {
    expect(generateUuidV4()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(generateUuidV4(() => 0)).toBe('00000000-0000-4000-8000-000000000000');
  });

  it('reuses the same key for an identical payload while the result is unknown', () => {
    let count = 0;
    const manager = createPublishIntentManager({ generateKey: () => `key-${++count}` });

    const first = manager.prepare(payload);
    const retry = manager.prepare({ ...payload });

    expect(first).toMatchObject({ kind: 'new', intent: { key: 'key-1' } });
    expect(retry).toMatchObject({ kind: 'retry', intent: { key: 'key-1' } });
    expect(count).toBe(1);
  });

  it('creates a new key for the next publish intent after a definite result', () => {
    let count = 0;
    const manager = createPublishIntentManager({ generateKey: () => `key-${++count}` });

    manager.prepare(payload);
    manager.settle();
    const next = manager.prepare(payload);

    expect(next).toMatchObject({ kind: 'new', intent: { key: 'key-2' } });
  });

  it('does not silently send changed content with an unresolved key', () => {
    let count = 0;
    const manager = createPublishIntentManager({ generateKey: () => `key-${++count}` });

    manager.prepare(payload);
    expect(manager.prepare({ ...payload, priceCents: 1700 })).toMatchObject({
      kind: 'mismatch',
      intent: { key: 'key-1' },
    });
    manager.discard();
    expect(manager.prepare({ ...payload, priceCents: 1700 })).toMatchObject({
      kind: 'new',
      intent: { key: 'key-2' },
    });
  });

  it('persists pending intent per user so a rebuilt manager reuses the same key', () => {
    const storage = memoryStorage();
    let count = 0;
    const firstManager = createPublishIntentManager({
      ownerId: 'user-a',
      storage,
      generateKey: () => `key-${++count}`,
    });

    expect(firstManager.prepare(payload)).toMatchObject({
      kind: 'new',
      intent: { key: 'key-1' },
    });

    const rebuilt = createPublishIntentManager({
      ownerId: 'user-a',
      storage,
      generateKey: () => `rebuilt-${++count}`,
    });
    expect(rebuilt.peek()).toMatchObject({ key: 'key-1', payload });
    expect(rebuilt.prepare({ ...payload })).toMatchObject({
      kind: 'retry',
      intent: { key: 'key-1' },
    });
    expect(count).toBe(1);
  });

  it('isolates pending intents between users sharing the same storage and clears only the requested user', () => {
    const storage = memoryStorage();
    const userA = createPublishIntentManager({
      ownerId: 'user-a',
      storage,
      generateKey: () => 'key-a',
    });
    const userB = createPublishIntentManager({
      ownerId: 'user-b',
      storage,
      generateKey: () => 'key-b',
    });

    userA.prepare(payload);
    expect(userB.peek()).toBeNull();
    expect(userB.prepare(payload)).toMatchObject({
      kind: 'new',
      intent: { key: 'key-b' },
    });
    expect(userA.peek()).toMatchObject({ key: 'key-a' });
    expect(userB.peek()).toMatchObject({ key: 'key-b' });

    clearPublishIntentForUser(storage, 'user-a');
    expect(userA.peek()).toBeNull();
    expect(userB.peek()).toMatchObject({ key: 'key-b' });
  });
});
