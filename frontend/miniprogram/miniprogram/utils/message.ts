import { ApiError } from '../services/api-client';
import { generateUuidV4 } from '../services/idempotency';

export const MAX_MESSAGE_LENGTH = 500;

export function countUnicodeChars(value: string): number {
  return Array.from(value).length;
}

export type MessageDraftValidation =
  | { ok: true; body: string; length: number }
  | { ok: false; message: string; length: number };

export function validateMessageDraft(raw: string): MessageDraftValidation {
  const body = raw.trim();
  const length = countUnicodeChars(body);
  if (length === 0) {
    return { ok: false, message: '请输入消息内容', length };
  }
  if (length > MAX_MESSAGE_LENGTH) {
    return { ok: false, message: `消息最多 ${MAX_MESSAGE_LENGTH} 个字符`, length };
  }
  return { ok: true, body, length };
}

export interface MessageSendIntent {
  clientMessageId: string;
  body: string;
}

export type PrepareMessageResult =
  | { kind: 'new' | 'retry' | 'mismatch'; intent: MessageSendIntent };

export interface MessageSendManager {
  prepare(body: string): PrepareMessageResult;
  settle(clientMessageId?: string): void;
  acknowledge(clientMessageId: string): boolean;
  peek(): MessageSendIntent | null;
}

export function createMessageSendManager(
  generateId: () => string = generateUuidV4,
): MessageSendManager {
  let pending: MessageSendIntent | null = null;
  return {
    prepare(body) {
      if (pending) {
        return {
          kind: pending.body === body ? 'retry' : 'mismatch',
          intent: pending,
        };
      }
      pending = { clientMessageId: generateId(), body };
      return { kind: 'new', intent: pending };
    },
    settle(clientMessageId) {
      if (!pending) {
        return;
      }
      if (clientMessageId && pending.clientMessageId !== clientMessageId) {
        return;
      }
      pending = null;
    },
    acknowledge(clientMessageId) {
      if (pending?.clientMessageId !== clientMessageId) {
        return false;
      }
      pending = null;
      return true;
    },
    peek() {
      return pending;
    },
  };
}

export function isRetryableMessageError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}

function normalizeDecimalId(id: string): string {
  const normalized = id.replace(/^0+/, '');
  return normalized || '0';
}

/** Compares positive decimal strings without converting them to Number. */
export function compareDecimalIds(left: string, right: string): number {
  const a = normalizeDecimalId(left);
  const b = normalizeDecimalId(right);
  if (a.length !== b.length) {
    return a.length < b.length ? -1 : 1;
  }
  return a === b ? 0 : a < b ? -1 : 1;
}

export function maxDecimalId(
  current: string | null,
  candidates: readonly string[],
): string | null {
  let max = current;
  for (const candidate of candidates) {
    if (max === null || compareDecimalIds(candidate, max) > 0) {
      max = candidate;
    }
  }
  return max;
}
