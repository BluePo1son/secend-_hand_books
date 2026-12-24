import type { ApiStorage } from './api-client';
import {
  BOOK_CONDITIONS,
  LISTING_CATEGORIES,
  type ListingInput,
} from './api';

export const PUBLISH_INTENT_KEY_PREFIX = 'shuxiang.publish.pending.';

export function publishIntentStorageKey(ownerId: string): string {
  return `${PUBLISH_INTENT_KEY_PREFIX}${encodeURIComponent(ownerId)}`;
}

export function clearPublishIntentForUser(
  storage: ApiStorage,
  ownerId: string | null | undefined,
): void {
  if (ownerId) {
    storage.remove(publishIntentStorageKey(ownerId));
  }
}

export interface PublishIntent {
  key: string;
  payload: ListingInput;
  fingerprint: string;
}

export type PrepareIntentResult =
  | { kind: 'new'; intent: PublishIntent }
  | { kind: 'retry'; intent: PublishIntent }
  | { kind: 'mismatch'; intent: PublishIntent };

export interface PublishIntentManager {
  prepare(payload: ListingInput): PrepareIntentResult;
  settle(): void;
  discard(): void;
  peek(): PublishIntent | null;
}

/** Generates RFC 4122 version-4 UUIDs for publishing idempotency (not authentication). */
export function generateUuidV4(random: () => number = Math.random): string {
  const bytes = new Uint8Array(16);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(random() * 256) & 0xff;
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-');
}

function fingerprintPayload(payload: ListingInput): string {
  return JSON.stringify([
    payload.category,
    payload.title,
    payload.originalPriceCents,
    payload.priceCents,
    payload.conditionLevel,
    payload.conditionNote,
    payload.imageKeys,
  ]);
}

export interface PublishIntentManagerOptions {
  ownerId?: string;
  storage?: ApiStorage;
  generateKey?: () => string;
}

function isListingInput(value: unknown): value is ListingInput {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const payload = value as Partial<ListingInput>;
  return (
    typeof payload.category === 'string' &&
    (LISTING_CATEGORIES as readonly string[]).includes(payload.category) &&
    typeof payload.title === 'string' &&
    typeof payload.originalPriceCents === 'number' &&
    Number.isInteger(payload.originalPriceCents) &&
    typeof payload.priceCents === 'number' &&
    Number.isInteger(payload.priceCents) &&
    typeof payload.conditionLevel === 'string' &&
    (BOOK_CONDITIONS as readonly string[]).includes(payload.conditionLevel) &&
    typeof payload.conditionNote === 'string' &&
    Array.isArray(payload.imageKeys) &&
    payload.imageKeys.length >= 1 &&
    payload.imageKeys.every((key) => typeof key === 'string' && key.length > 0)
  );
}

function isStoredIntent(value: unknown): value is PublishIntent {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const intent = value as Partial<PublishIntent>;
  return (
    typeof intent.key === 'string' &&
    intent.key.length > 0 &&
    isListingInput(intent.payload) &&
    typeof intent.fingerprint === 'string'
  );
}

export function createPublishIntentManager(
  options: PublishIntentManagerOptions = {},
): PublishIntentManager {
  const generateKey = options.generateKey ?? generateUuidV4;
  const storage = options.storage;
  const ownerId = options.ownerId;
  const storageKey = storage && ownerId ? publishIntentStorageKey(ownerId) : null;
  let memoryPending: PublishIntent | null = null;

  function persist(pending: PublishIntent | null): void {
    memoryPending = pending;
    if (!storage || !storageKey) {
      return;
    }
    if (pending) {
      storage.set(storageKey, JSON.stringify({ ownerId, intent: pending }));
    } else {
      storage.remove(storageKey);
    }
  }

  function readPending(): PublishIntent | null {
    if (!storage || !storageKey) {
      return memoryPending;
    }
    const raw = storage.get(storageKey);
    if (!raw) {
      memoryPending = null;
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as { ownerId?: unknown; intent?: unknown };
      if (
        parsed.ownerId !== ownerId ||
        !isStoredIntent(parsed.intent) ||
        parsed.intent.fingerprint !== fingerprintPayload(parsed.intent.payload)
      ) {
        storage.remove(storageKey);
        memoryPending = null;
        return null;
      }
      memoryPending = parsed.intent;
      return parsed.intent;
    } catch {
      storage.remove(storageKey);
      memoryPending = null;
      return null;
    }
  }

  return {
    prepare(payload: ListingInput): PrepareIntentResult {
      const fingerprint = fingerprintPayload(payload);
      const pending = readPending();
      if (pending) {
        if (pending.fingerprint === fingerprint) {
          return { kind: 'retry', intent: pending };
        }
        return { kind: 'mismatch', intent: pending };
      }
      const intent: PublishIntent = { key: generateKey(), payload: { ...payload }, fingerprint };
      persist(intent);
      return { kind: 'new', intent };
    },

    settle(): void {
      persist(null);
    },

    discard(): void {
      persist(null);
    },

    peek(): PublishIntent | null {
      return readPending();
    },
  };
}
