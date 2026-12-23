import type { ApiStorage } from './api-client';
import { generateUuidV4 } from './idempotency';
import type { ReasonCodeValue, ReportTargetType } from './api';

export const REPORT_INTENT_KEY_PREFIX = 'shuxiang.report.pending.';
export function reportIntentStorageKey(ownerId: string): string {
  return `${REPORT_INTENT_KEY_PREFIX}${encodeURIComponent(ownerId)}`;
}
export function clearReportIntentForUser(storage: ApiStorage, ownerId: string | null | undefined): void {
  if (ownerId) storage.remove(reportIntentStorageKey(ownerId));
}
export interface ReportIntentPayload {
  targetType: ReportTargetType;
  targetId: string;
  reasonCode: ReasonCodeValue;
  detail: string;
}
export interface ReportIntent {
  key: string;
  payload: ReportIntentPayload;
  fingerprint: string;
}
function normalize(input: ReportIntentPayload): ReportIntentPayload {
  return { ...input, targetId: input.targetId.trim(), detail: input.detail.trim() };
}
function fingerprint(payload: ReportIntentPayload): string {
  return JSON.stringify([payload.targetType, payload.targetId, payload.reasonCode, payload.detail]);
}
function validPayload(value: unknown): value is ReportIntentPayload {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<ReportIntentPayload>;
  return (
    ['LISTING', 'USER', 'MESSAGE'].includes(p.targetType ?? '') &&
    ['FALSE_INFO', 'PROHIBITED_BOOK', 'FRAUD', 'HARASSMENT', 'OTHER'].includes(p.reasonCode ?? '') &&
    typeof p.targetId === 'string' && p.targetId.length > 0 &&
    typeof p.detail === 'string'
  );
}
export function createReportIntentManager(options: { ownerId?: string; storage?: ApiStorage; generateKey?: () => string } = {}) {
  const generateKey = options.generateKey ?? generateUuidV4;
  const { ownerId, storage } = options;
  const storageKey = storage && ownerId ? reportIntentStorageKey(ownerId) : null;
  let memory: ReportIntent | null = null;
  const persist = (intent: ReportIntent | null) => {
    memory = intent;
    if (!storage || !storageKey) return;
    if (intent) storage.set(storageKey, JSON.stringify({ ownerId, intent }));
    else storage.remove(storageKey);
  };
  const read = (): ReportIntent | null => {
    if (!storage || !storageKey) return memory;
    const raw = storage.get(storageKey);
    if (!raw) { memory = null; return null; }
    try {
      const parsed = JSON.parse(raw) as { ownerId?: unknown; intent?: Partial<ReportIntent> };
      if (parsed.ownerId !== ownerId || !parsed.intent || typeof parsed.intent.key !== 'string' ||
          !parsed.intent.key || !validPayload(parsed.intent.payload) ||
          parsed.intent.fingerprint !== fingerprint(parsed.intent.payload)) {
        storage.remove(storageKey); memory = null; return null;
      }
      memory = parsed.intent as ReportIntent;
      return memory;
    } catch { storage.remove(storageKey); memory = null; return null; }
  };
  return {
    prepare(input: ReportIntentPayload): { kind: 'new' | 'retry' | 'mismatch'; intent: ReportIntent } {
      const payload = normalize(input);
      const fp = fingerprint(payload);
      const pending = read();
      if (pending) return { kind: pending.fingerprint === fp ? 'retry' : 'mismatch', intent: pending };
      const intent: ReportIntent = { key: generateKey(), payload, fingerprint: fp };
      persist(intent);
      return { kind: 'new', intent };
    },
    settle(key?: string) {
      const pending = read();
      if (!pending || (key && pending.key !== key)) return;
      persist(null);
    },
    discard() { persist(null); },
    peek() { return read(); },
  };
}
export type ReportIntentManager = ReturnType<typeof createReportIntentManager>;
