import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  SESSION_TOKEN_KEY,
  TransportResponse,
  createApiClient,
  type ApiStorage,
} from '../miniprogram/services/api-client';

const baseUrl = 'http://api.test/api/v1';
const loginPayload = {
  token: 'session-token-abc',
  user: {
    id: '11111111-1111-4111-8111-111111111111',
    nickname: '书巷同学',
    avatarKey: 'avatar_default',
    campusVerificationStatus: 'UNVERIFIED',
    status: 'ACTIVE',
  },
  nextStep: 'verification',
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

describe('miniprogram API client', () => {
  it('logs in with the code, stores the token, and returns the login result', async () => {
    const storage = memoryStorage();
    const transport = vi.fn(
      async (): Promise<TransportResponse> => ({
        statusCode: 200,
        data: { data: loginPayload },
      }),
    );
    const api = createApiClient({ baseUrl, transport, storage });

    await expect(api.loginWithWechatCode('wx-code-1')).resolves.toEqual(loginPayload);
    expect(transport).toHaveBeenCalledWith({
      url: `${baseUrl}/auth/wechat-login`,
      method: 'POST',
      data: { code: 'wx-code-1' },
      headers: { 'content-type': 'application/json', Accept: 'application/json' },
    });
    expect(storage.values.get(SESSION_TOKEN_KEY)).toBe('session-token-abc');
  });

  it('loads /me with the stored bearer token', async () => {
    const storage = memoryStorage();
    storage.set(SESSION_TOKEN_KEY, 'stored-token');
    const transport = vi.fn(
      async (): Promise<TransportResponse> => ({
        statusCode: 200,
        data: { data: loginPayload.user },
      }),
    );
    const api = createApiClient({ baseUrl, transport, storage });

    await expect(api.getMe()).resolves.toEqual(loginPayload.user);
    expect(transport).toHaveBeenCalledWith({
      url: `${baseUrl}/me`,
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: 'Bearer stored-token' },
    });
  });

  it('maps structured API errors and clears an invalid session', async () => {
    const storage = memoryStorage();
    storage.set(SESSION_TOKEN_KEY, 'expired-token');
    const transport = vi.fn(
      async (): Promise<TransportResponse> => ({
        statusCode: 401,
        data: {
          error: {
            code: 'AUTH_INVALID_SESSION',
            message: '登录状态已失效，请重新登录',
            requestId: 'req-1',
          },
        },
      }),
    );
    const api = createApiClient({ baseUrl, transport, storage });

    const error = await api.getMe().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 401,
      code: 'AUTH_INVALID_SESSION',
      message: '登录状态已失效，请重新登录',
      requestId: 'req-1',
      tokenInvalidated: true,
    });
    expect(storage.values.has(SESSION_TOKEN_KEY)).toBe(false);
  });

  it('does not clear a newer stored token when an older in-flight request receives 401', async () => {
    const storage = memoryStorage();
    storage.set(SESSION_TOKEN_KEY, 'old-token');
    let respond: ((response: TransportResponse) => void) | undefined;
    const transport = vi.fn(
      () =>
        new Promise<TransportResponse>((resolve) => {
          respond = resolve;
        }),
    );
    const api = createApiClient({ baseUrl, transport, storage });

    const pending = api.getMe().catch((caught: unknown) => caught);
    expect(transport).toHaveBeenCalledWith(
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer old-token' }) }),
    );
    storage.set(SESSION_TOKEN_KEY, 'new-token');
    respond?.({
      statusCode: 401,
      data: {
        error: {
          code: 'AUTH_INVALID_SESSION',
          message: '旧会话已失效',
          requestId: 'req-old-token',
        },
      },
    });

    const error = await pending;
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 401,
      code: 'AUTH_INVALID_SESSION',
      requestId: 'req-old-token',
      tokenInvalidated: false,
    });
    expect(storage.get(SESSION_TOKEN_KEY)).toBe('new-token');
  });

  it('requires a local token before calling /me', async () => {
    const transport = vi.fn();
    const api = createApiClient({ baseUrl, transport, storage: memoryStorage() });

    await expect(api.getMe()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(transport).not.toHaveBeenCalled();
  });

  it('revokes the session and clears the local token on logout', async () => {
    const storage = memoryStorage();
    storage.set(SESSION_TOKEN_KEY, 'active-token');
    const transport = vi.fn(async () => ({
      statusCode: 204,
      data: '',
    }));
    const api = createApiClient({ baseUrl, transport, storage });

    await api.logout();
    expect(transport).toHaveBeenCalledWith({
      url: `${baseUrl}/auth/logout`,
      method: 'POST',
      headers: { Accept: 'application/json', Authorization: 'Bearer active-token' },
    });
    expect(storage.values.has(SESSION_TOKEN_KEY)).toBe(false);
  });

  it('does not remove a newer login token when an older logout finishes late', async () => {
    const storage = memoryStorage();
    storage.set(SESSION_TOKEN_KEY, 'old-logout-token');
    let respond: ((response: TransportResponse) => void) | undefined;
    const transport = vi.fn(
      () =>
        new Promise<TransportResponse>((resolve) => {
          respond = resolve;
        }),
    );
    const api = createApiClient({ baseUrl, transport, storage });

    const pendingLogout = api.logout();
    storage.set(SESSION_TOKEN_KEY, 'new-login-token');
    respond?.({ statusCode: 204, data: '' });
    await pendingLogout;

    expect(storage.get(SESSION_TOKEN_KEY)).toBe('new-login-token');
  });
});
