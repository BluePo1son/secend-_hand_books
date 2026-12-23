import { describe, expect, it } from 'vitest';
import type { ApiStorage } from '../miniprogram/services/api-client';
import {
  clearReservationIntentForUser,
  createReservationIntentManager,
  reservationIntentStorageKey,
} from '../miniprogram/services/reservation-idempotency';

function memoryStorage(): ApiStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
  };
}
const input = { listingId: 'listing-1', slotStart: 'slot-1', locationId: 'loc-1', note: ' 请带上册 ' };

describe('reservation idempotency intent persistence', () => {
  it('persists a new intent by user, reuses the key across manager recreation and blocks changed payloads', () => {
    const storage = memoryStorage();
    const first = createReservationIntentManager({ ownerId: 'buyer-1', storage, generateKey: () => 'key-1' });
    const created = first.prepare(input);
    expect(created).toMatchObject({ kind: 'new', intent: { key: 'key-1', payload: { note: '请带上册' } } });
    expect(storage.values.has(reservationIntentStorageKey('buyer-1'))).toBe(true);

    const rebuilt = createReservationIntentManager({ ownerId: 'buyer-1', storage, generateKey: () => 'key-2' });
    expect(rebuilt.peek()).toEqual(created.intent);
    expect(rebuilt.prepare({ ...input, note: '请带上册' })).toMatchObject({ kind: 'retry', intent: { key: 'key-1' } });
    expect(rebuilt.prepare({ ...input, slotStart: 'slot-2' })).toMatchObject({ kind: 'mismatch', intent: { key: 'key-1' } });
    expect(storage.values.has(reservationIntentStorageKey('buyer-1'))).toBe(true);
  });

  it('isolates accounts, settles only the matching key, and clears only the target user', () => {
    const storage = memoryStorage();
    const buyer = createReservationIntentManager({ ownerId: 'buyer-1', storage, generateKey: () => 'key-buyer' });
    const other = createReservationIntentManager({ ownerId: 'buyer-2', storage, generateKey: () => 'key-other' });
    buyer.prepare(input);
    other.prepare(input);
    expect(other.peek()?.key).toBe('key-other');
    expect(buyer.peek()?.key).toBe('key-buyer');

    buyer.settle('not-this-key');
    expect(buyer.peek()?.key).toBe('key-buyer');
    buyer.settle('key-buyer');
    expect(buyer.peek()).toBeNull();
    expect(other.peek()?.key).toBe('key-other');
    clearReservationIntentForUser(storage, 'buyer-2');
    expect(other.peek()).toBeNull();
  });

  it('discards corrupt, wrong-owner or tampered persisted records', () => {
    const storage = memoryStorage();
    const key = reservationIntentStorageKey('buyer-1');
    storage.set(key, '{broken');
    const manager = createReservationIntentManager({ ownerId: 'buyer-1', storage });
    expect(manager.peek()).toBeNull();
    expect(storage.values.has(key)).toBe(false);

    storage.set(key, JSON.stringify({ ownerId: 'buyer-2', intent: { key: 'x', payload: {}, fingerprint: 'bad' } }));
    expect(manager.peek()).toBeNull();
    storage.set(key, JSON.stringify({
      ownerId: 'buyer-1',
      intent: { key: 'x', payload: { ...input, note: '请带上册' }, fingerprint: 'tampered' },
    }));
    expect(manager.peek()).toBeNull();

    const next = manager.prepare(input);
    expect(next.kind).toBe('new');
    manager.discard();
    expect(storage.values.has(key)).toBe(false);
  });

  it('keeps unresolved intents per listing so an uncertain booking for book A never blocks book B', () => {
    const storage = memoryStorage();
    const pageA = createReservationIntentManager({
      ownerId: 'buyer-1',
      listingId: 'listing-1',
      storage,
      generateKey: () => 'key-a',
    });
    const preparedA = pageA.prepare(input);
    expect(preparedA).toMatchObject({ kind: 'new', intent: { key: 'key-a' } });

    const pageB = createReservationIntentManager({
      ownerId: 'buyer-1',
      listingId: 'listing-2',
      storage,
      generateKey: () => 'key-b',
    });
    expect(pageB.peek()).toBeNull();
    const preparedB = pageB.prepare({ ...input, listingId: 'listing-2', slotStart: 'slot-2' });
    expect(preparedB).toMatchObject({ kind: 'new', intent: { key: 'key-b', payload: { listingId: 'listing-2' } } });

    const rebuiltA = createReservationIntentManager({ ownerId: 'buyer-1', listingId: 'listing-1', storage });
    expect(rebuiltA.peek()?.key).toBe('key-a');
    rebuiltA.discard();
    expect(rebuiltA.peek()).toBeNull();
    expect(pageB.peek()?.key).toBe('key-b');

    clearReservationIntentForUser(storage, 'buyer-1');
    expect(createReservationIntentManager({ ownerId: 'buyer-1', storage }).peek('listing-2')).toBeNull();
  });
});
