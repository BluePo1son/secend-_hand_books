import { describe, expect, it } from 'vitest';
import { ApiError } from '../services/api';
import { isAdminSessionError, isAdminSessionExpiredError } from './errors';

describe('admin session error classification', () => {
  it('classifies expiry strictly by the backend error code, not by message text', () => {
    expect(
      isAdminSessionExpiredError(
        new ApiError('任意服务端文案，不含过期关键词', 401, 'ADMIN_AUTH_INVALID_SESSION'),
      ),
    ).toBe(true);
    expect(
      isAdminSessionExpiredError(
        new ApiError('登录状态已失效，请重新登录', 401, 'ADMIN_AUTH_REQUIRED'),
      ),
    ).toBe(false);
    expect(
      isAdminSessionError(new ApiError('登录状态已失效，请重新登录', 401, 'ADMIN_AUTH_REQUIRED')),
    ).toBe(true);
    expect(
      isAdminSessionExpiredError(new ApiError('登录状态已失效', 403, 'FORBIDDEN')),
    ).toBe(false);
  });
});
