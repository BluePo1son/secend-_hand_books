import { describe, expect, it } from 'vitest';
import { ApiError } from '../miniprogram/services/api-client';
import { formatApiError, isUncertainError } from '../miniprogram/utils/errors';

describe('API error presentation', () => {
  it('maps known error codes and keeps the requestId for troubleshooting', () => {
    const error = new ApiError('服务端文案', 403, 'VERIFICATION_REQUIRED', 'req-1');
    expect(formatApiError(error)).toBe('请先完成校内认证（参考编号：req-1）');
    expect(formatApiError(new ApiError('x', 403, 'ACCOUNT_BANNED'))).toContain('封禁');
    expect(formatApiError(new ApiError('x', 409, 'IDEMPOTENCY_KEY_CONFLICT'))).toContain(
      '我的发布',
    );
  });

  it('falls back to the server message for unknown codes and to the fallback for non-API errors', () => {
    expect(formatApiError(new ApiError('服务端说明', 409, 'UNKNOWN_CODE', 'req-2'))).toBe(
      '服务端说明（参考编号：req-2）',
    );
    expect(formatApiError(new Error('boom'), '加载失败')).toBe('加载失败');
  });

  it('classifies network failures and 5xx responses as uncertain outcomes', () => {
    expect(isUncertainError(new ApiError('network', 0, 'NETWORK_ERROR'))).toBe(true);
    expect(isUncertainError(new ApiError('busy', 503, 'SERVICE_UNAVAILABLE'))).toBe(true);
    expect(isUncertainError(new ApiError('conflict', 409, 'IDEMPOTENCY_KEY_CONFLICT'))).toBe(
      false,
    );
    expect(isUncertainError(new Error('not api'))).toBe(false);
  });
});
