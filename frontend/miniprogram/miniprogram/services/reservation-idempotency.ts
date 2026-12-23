import type { ApiStorage } from './api-client';
import { generateUuidV4 } from './idempotency';

export const RESERVATION_INTENT_KEY_PREFIX = 'shuxiang.reservation.pending.';

export function reservationIntentStorageKey(ownerId: string): string {
  return `${RESERVATION_INTENT_KEY_PREFIX}${encodeURIComponent(ownerId)}`;
}

export function clearReservationIntentForUser(
  storage: ApiStorage,
  ownerId: string | null | undefined,
): void {
  if (ownerId) {
    storage.remove(reservationIntentStorageKey(ownerId));
  }
}

export interface ReservationIntentPayload {
  listingId: string;
  slotStart: string;
  locationId: string;
  note: string;
}

export interface ReservationIntentInput {
  listingId: string;
  slotStart: string;
  locationId: string;
  note?: string;
}

export interface ReservationIntent {
  key: string;
  payload: ReservationIntentPayload;
  fingerprint: string;
}

export interface ReservationIntentManager {
  prepare(input: ReservationIntentInput): {
    kind: 'new' | 'retry' | 'mismatch';
    intent: ReservationIntent;
  };
  settle(key?: string): void;
  discard(): void;
  peek(): ReservationIntent | null;
}

function normalizePayload(input: ReservationIntentInput): ReservationIntentPayload {
  return {
    listingId: input.listingId,
    slotStart: input.slotStart,
    locationId: input.locationId,
    note: (input.note ?? '').trim(),
  };
}

function fingerprintPayload(payload: ReservationIntentPayload): string {
  return JSON.stringify([payload.listingId, payload.slotStart, payload.locationId, payload.note]);
}

function isStoredPayload(value: unknown): value is ReservationIntentPayload {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const payload = value as Partial<ReservationIntentPayload>;
  return (
    typeof payload.listingId === 'string' &&
    payload.listingId.length > 0 &&
    typeof payload.slotStart === 'string' &&
    payload.slotStart.length > 0 &&
    typeof payload.locationId === 'string' &&
    payload.locationId.length > 0 &&
    typeof payload.note === 'string'
  );
}

function isStoredIntent(value: unknown): value is ReservationIntent {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const intent = value as Partial<ReservationIntent>;
  return (
    typeof intent.key === 'string' &&
    intent.key.length > 0 &&
    isStoredPayload(intent.payload) &&
    typeof intent.fingerprint === 'string' &&
    intent.fingerprint === fingerprintPayload(intent.payload)
  );
}

export function createReservationIntentManager(options: {
  ownerId?: string;
  storage?: ApiStorage;
  generateKey?: () => string;
} = {}): ReservationIntentManager {
  const generateKey = options.generateKey ?? generateUuidV4;
  const { storage, ownerId } = options;
  const storageKey = storage && ownerId ? reservationIntentStorageKey(ownerId) : null;
  let memoryPending: ReservationIntent | null = null;

  function persist(pending: ReservationIntent | null): void {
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

  function readPending(): ReservationIntent | null {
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
        !isStoredIntent(parsed.intent)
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
    prepare(input) {
      const payload = normalizePayload(input);
      const fingerprint = fingerprintPayload(payload);
      const pending = readPending();
      if (pending) {
        return {
          kind: pending.fingerprint === fingerprint ? 'retry' : 'mismatch',
          intent: pending,
        };
      }
      const intent: ReservationIntent = { key: generateKey(), payload, fingerprint };
      persist(intent);
      return { kind: 'new', intent };
    },

    settle(key) {
      const pending = readPending();
      if (!pending || (key && pending.key !== key)) {
        return;
      }
      persist(null);
    },

    discard() {
      persist(null);
    },

    peek() {
      return readPending();
    },
  };
}
