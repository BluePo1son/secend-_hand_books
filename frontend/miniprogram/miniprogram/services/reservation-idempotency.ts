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
  peek(listingId?: string): ReservationIntent | null;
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
  listingId?: string;
  storage?: ApiStorage;
  generateKey?: () => string;
} = {}): ReservationIntentManager {
  const generateKey = options.generateKey ?? generateUuidV4;
  const { storage, ownerId } = options;
  const storageKey = storage && ownerId ? reservationIntentStorageKey(ownerId) : null;
  let memoryMap: Record<string, ReservationIntent> = {};
  let activeListingId: string | null = options.listingId ?? null;

  function readMap(): Record<string, ReservationIntent> {
    if (!storage || !storageKey) {
      return { ...memoryMap };
    }
    const raw = storage.get(storageKey);
    if (!raw) {
      memoryMap = {};
      return {};
    }
    try {
      const parsed = JSON.parse(raw) as {
        ownerId?: unknown;
        intents?: unknown;
        intent?: unknown;
      };
      if (parsed.ownerId !== ownerId) {
        throw new Error('owner');
      }
      const next: Record<string, ReservationIntent> = {};
      if (parsed.intents && typeof parsed.intents === 'object' && !Array.isArray(parsed.intents)) {
        for (const [listingId, candidate] of Object.entries(parsed.intents)) {
          if (isStoredIntent(candidate) && candidate.payload.listingId === listingId) {
            next[listingId] = candidate;
          }
        }
      } else if (isStoredIntent(parsed.intent)) {
        // Migrate the first M4A single-intent format without losing an unresolved submission.
        next[parsed.intent.payload.listingId] = parsed.intent;
      } else {
        throw new Error('shape');
      }
      memoryMap = next;
      return next;
    } catch {
      storage.remove(storageKey);
      memoryMap = {};
      return {};
    }
  }

  function writeMap(intents: Record<string, ReservationIntent>): void {
    memoryMap = intents;
    if (!storage || !storageKey) {
      return;
    }
    if (Object.keys(intents).length === 0) {
      storage.remove(storageKey);
    } else {
      storage.set(storageKey, JSON.stringify({ ownerId, intents }));
    }
  }

  function targetListingId(listingId?: string): string | null {
    return listingId ?? activeListingId;
  }

  return {
    prepare(input) {
      const payload = normalizePayload(input);
      const fingerprint = fingerprintPayload(payload);
      const listingId = payload.listingId;
      activeListingId = listingId;
      const intents = readMap();
      const pending = intents[listingId];
      if (pending) {
        return {
          kind: pending.fingerprint === fingerprint ? 'retry' : 'mismatch',
          intent: pending,
        };
      }
      const intent: ReservationIntent = { key: generateKey(), payload, fingerprint };
      intents[listingId] = intent;
      writeMap(intents);
      return { kind: 'new', intent };
    },

    settle(key) {
      const intents = readMap();
      const ids = activeListingId && intents[activeListingId]
        ? [activeListingId]
        : Object.keys(intents);
      let changed = false;
      for (const listingId of ids) {
        const pending = intents[listingId];
        if (pending && (!key || pending.key === key)) {
          delete intents[listingId];
          changed = true;
        }
      }
      if (changed) {
        writeMap(intents);
      }
    },

    discard() {
      const intents = readMap();
      const listingId = activeListingId;
      if (listingId && intents[listingId]) {
        delete intents[listingId];
        writeMap(intents);
      }
    },

    peek(listingId) {
      const intents = readMap();
      const id = targetListingId(listingId);
      if (id) {
        return intents[id] ?? null;
      }
      const remaining = Object.values(intents);
      return remaining.length === 1 ? remaining[0] : null;
    },
  };
}
