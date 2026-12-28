import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicUser } from '../miniprogram/services/api-client';

type UploadOptions = {
  url: string;
  filePath: string;
  name: string;
  header: Record<string, string>;
  success(response: { statusCode: number; data: string }): void;
  fail(error?: unknown): void;
};

const buyer: PublicUser = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};

let storage: Map<string, unknown>;
let navigation: string[];
let upload: UploadOptions | null;

beforeEach(() => {
  vi.resetModules();
  storage = new Map([['shuxiang.session.token', 'buyer-token']]);
  navigation = [];
  upload = null;
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    uploadFile: (options: UploadOptions) => {
      upload = options;
    },
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
  };
});

describe('image upload session handling', () => {
  it('clears the active session and routes to login when a current-token upload gets 401', async () => {
    const [{ uploadListingImage }, { sessionState }, { SESSION_TOKEN_KEY }] = await Promise.all([
      import('../miniprogram/services/upload'),
      import('../miniprogram/state/session'),
      import('../miniprogram/services/api-client'),
    ]);
    sessionState.user = buyer;

    const pending = uploadListingImage('wxfile://tmp/photo.jpg').catch((error: unknown) => error);
    expect(upload?.header.Authorization).toBe('Bearer buyer-token');
    upload?.success({
      statusCode: 401,
      data: JSON.stringify({
        error: { code: 'AUTH_INVALID_SESSION', message: '登录状态已失效', requestId: 'req-upload' },
      }),
    });

    const error = await pending;
    expect(error).toMatchObject({
      status: 401,
      code: 'AUTH_INVALID_SESSION',
      requestId: 'req-upload',
      tokenInvalidated: true,
    });
    expect(storage.has(SESSION_TOKEN_KEY)).toBe(false);
    expect(sessionState.user).toBeNull();
    expect(navigation).toEqual(['reLaunch:/pages/index/index']);
  });

  it('does not clear a newer session when an older upload returns 401', async () => {
    const [{ uploadAvatar }, { sessionState, setSessionUser }, { SESSION_TOKEN_KEY }] =
      await Promise.all([
        import('../miniprogram/services/upload'),
        import('../miniprogram/state/session'),
        import('../miniprogram/services/api-client'),
      ]);
    sessionState.user = buyer;

    const pending = uploadAvatar('wxfile://tmp/avatar.jpg').catch((error: unknown) => error);
    const nextUser: PublicUser = { ...buyer, id: 'buyer-2', nickname: '新账号' };
    storage.set(SESSION_TOKEN_KEY, 'new-token');
    setSessionUser(nextUser);
    upload?.success({
      statusCode: 401,
      data: JSON.stringify({
        error: { code: 'AUTH_INVALID_SESSION', message: '登录状态已失效', requestId: 'req-old' },
      }),
    });

    const error = await pending;
    expect(error).toMatchObject({ status: 401, requestId: 'req-old', tokenInvalidated: false });
    expect(storage.get(SESSION_TOKEN_KEY)).toBe('new-token');
    expect(sessionState.user).toEqual(nextUser);
    expect(navigation).toEqual([]);
  });
});
