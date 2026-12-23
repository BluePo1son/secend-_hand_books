import { describe, expect, it } from 'vitest';
import { ApiError } from '../miniprogram/services/api-client';
import {
  compareDecimalIds,
  countUnicodeChars,
  createMessageSendManager,
  isRetryableMessageError,
  maxDecimalId,
  validateMessageDraft,
} from '../miniprogram/utils/message';

describe('message text and opaque entry id utilities', () => {
  it('counts and validates Unicode code points rather than UTF-16 code units', () => {
    expect(countUnicodeChars('📚书')).toBe(2);
    expect(validateMessageDraft(`  ${'📚'.repeat(500)}  `)).toMatchObject({ ok: true });
    expect(validateMessageDraft('📚'.repeat(501))).toMatchObject({ ok: false });
    expect(validateMessageDraft('   \n  ')).toMatchObject({ ok: false });
    expect(validateMessageDraft('  你好  ')).toEqual({
      ok: true,
      body: '你好',
      length: 2,
    });
  });

  it('compares decimal ids as strings beyond Number.MAX_SAFE_INTEGER', () => {
    expect(compareDecimalIds('9', '10')).toBeLessThan(0);
    expect(compareDecimalIds('9007199254740992', '9007199254740993')).toBeLessThan(0);
    expect(compareDecimalIds('9007199254740993', '9007199254740992')).toBeGreaterThan(0);
    expect(compareDecimalIds('10', '010')).toBe(0);
    expect(maxDecimalId('9', ['8', '10', '2'])).toBe('10');
    expect(maxDecimalId(null, [])).toBeNull();
    expect(maxDecimalId('9007199254740993', ['9007199254740992'])).toBe('9007199254740993');
  });
});

describe('message send client id lifecycle', () => {
  it('uses a new id for each new message and reuses it only for an identical retry', () => {
    let count = 0;
    const manager = createMessageSendManager(() => `cid-${++count}`);

    const first = manager.prepare('你好');
    expect(first).toMatchObject({ kind: 'new', intent: { clientMessageId: 'cid-1', body: '你好' } });
    expect(manager.prepare('你好')).toMatchObject({
      kind: 'retry',
      intent: { clientMessageId: 'cid-1', body: '你好' },
    });
    expect(manager.prepare('改了内容')).toMatchObject({
      kind: 'mismatch',
      intent: { clientMessageId: 'cid-1', body: '你好' },
    });
    expect(count).toBe(1);

    manager.settle('cid-1');
    expect(manager.prepare('下一条')).toMatchObject({
      kind: 'new',
      intent: { clientMessageId: 'cid-2' },
    });
  });

  it('acknowledges an unknown outcome when the same clientMessageId arrives from polling', () => {
    const manager = createMessageSendManager(() => 'cid-ack');
    manager.prepare('超时但已落库');
    expect(manager.acknowledge('other-id')).toBe(false);
    expect(manager.acknowledge('cid-ack')).toBe(true);
    expect(manager.peek()).toBeNull();
  });

  it('classifies network and 5xx/503 failures as retryable with the same id, and 4xx as definite', () => {
    expect(isRetryableMessageError(new ApiError('net', 0, 'NETWORK_ERROR'))).toBe(true);
    expect(
      isRetryableMessageError(new ApiError('safety', 503, 'CONTENT_SECURITY_UNAVAILABLE')),
    ).toBe(true);
    expect(isRetryableMessageError(new ApiError('server', 500, 'INTERNAL_ERROR'))).toBe(true);
    expect(isRetryableMessageError(new ApiError('readonly', 409, 'CONVERSATION_READ_ONLY'))).toBe(
      false,
    );
    expect(isRetryableMessageError(new ApiError('length', 400, 'MESSAGE_LENGTH_INVALID'))).toBe(
      false,
    );
  });
});
