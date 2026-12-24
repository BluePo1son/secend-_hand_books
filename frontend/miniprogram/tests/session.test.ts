import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_TOKEN_KEY } from '../miniprogram/services/api-client';

const verifiedUser = {
  id: '11111111-1111-4111-8111-111111111111',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
} as const;

let storage: Map<string, unknown>;
let requests: Array<{ url: string; header: Record<string, string> }>;
let reply: (options: { success(r: { statusCode: number; data: unknown }): void; fail?(): void }) => void;
let reLaunches: string[];
let redirects: string[];
let removedBadgeIndices: number[];

beforeEach(() => {
  vi.resetModules();
  storage = new Map();
  requests = [];
  reLaunches = [];
  redirects = [];
  removedBadgeIndices = [];
  reply = (options) => {
    options.fail?.();
  };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: { url: string; header: Record<string, string>; success(r: { statusCode: number; data: unknown }): void; fail(): void }) => {
      requests.push(options);
      reply(options);
    },
    reLaunch: ({ url }: { url: string }) => {
      reLaunches.push(url);
    },
    redirectTo: ({ url }: { url: string }) => {
      redirects.push(url);
    },
    removeTabBarBadge: ({ index }: { index: number }) => {
      removedBadgeIndices.push(index);
    },
  };
});

describe('session routing and verified-page guard', () => {
  it('routes by verification state; a verified banned account may still read', async () => {
    const { postAuthUrlFor } = await import('../miniprogram/state/session');
    expect(postAuthUrlFor(null)).toBe('/pages/index/index');
    expect(postAuthUrlFor({ ...verifiedUser, campusVerificationStatus: 'PENDING' })).toBe(
      '/pages/verification/index',
    );
    expect(postAuthUrlFor({ ...verifiedUser, campusVerificationStatus: 'REJECTED' })).toBe(
      '/pages/verification/index',
    );
    expect(postAuthUrlFor(verifiedUser)).toBe('/pages/home/index');
    expect(postAuthUrlFor({ ...verifiedUser, status: 'BANNED' })).toBe('/pages/home/index');
  });

  it('redirects to login without a request when the local token is absent', async () => {
    const { guardVerifiedPage, sessionState } = await import('../miniprogram/state/session');
    sessionState.user = verifiedUser;

    await expect(guardVerifiedPage()).resolves.toBeNull();
    expect(requests).toHaveLength(0);
    expect(reLaunches).toEqual(['/pages/index/index']);
    expect(sessionState.user).toBeNull();
  });

  it('allows a verified user after refreshing /me and stores the session summary', async () => {
    storage.set(SESSION_TOKEN_KEY, 'session-token');
    reply = (options) =>
      options.success({ statusCode: 200, data: { data: verifiedUser } });
    const { guardVerifiedPage, sessionState } = await import('../miniprogram/state/session');

    await expect(guardVerifiedPage()).resolves.toEqual(verifiedUser);
    expect(requests[0]).toMatchObject({
      url: 'http://127.0.0.1:3000/api/v1/me',
      header: { Authorization: 'Bearer session-token' },
    });
    expect(sessionState.user).toEqual(verifiedUser);
    expect(reLaunches).toEqual([]);
    expect(redirects).toEqual([]);
  });

  it('clears message badge and conversation cache when a logged-in account is no longer verified', async () => {
    storage.set(SESSION_TOKEN_KEY, 'session-token');
    reply = (options) =>
      options.success({
        statusCode: 200,
        data: { data: { ...verifiedUser, campusVerificationStatus: 'PENDING' } },
      });
    const { guardVerifiedPage, sessionState } = await import('../miniprogram/state/session');
    const { getRememberedConversation, rememberConversation } = await import(
      '../miniprogram/state/conversation-cache'
    );
    sessionState.user = verifiedUser;
    rememberConversation(verifiedUser.id, { id: 'cached-conversation' } as never);
    removedBadgeIndices = [];

    await expect(guardVerifiedPage()).resolves.toBeNull();
    expect(redirects).toEqual(['/pages/verification/index']);
    expect(reLaunches).toEqual([]);
    expect(sessionState.user?.campusVerificationStatus).toBe('PENDING');
    expect(getRememberedConversation(verifiedUser.id, 'cached-conversation')).toBeNull();
    expect(removedBadgeIndices).toContain(2);
  });

  it('clears an invalid stored session and returns to login on 401', async () => {
    storage.set(SESSION_TOKEN_KEY, 'expired');
    reply = (options) =>
      options.success({
        statusCode: 401,
        data: {
          error: {
            code: 'AUTH_INVALID_SESSION',
            message: '登录状态已失效',
            requestId: 'req-auth',
          },
        },
      });
    const { guardVerifiedPage, sessionState } = await import('../miniprogram/state/session');

    await expect(guardVerifiedPage()).resolves.toBeNull();
    expect(storage.has(SESSION_TOKEN_KEY)).toBe(false);
    expect(sessionState.user).toBeNull();
    expect(reLaunches).toEqual(['/pages/index/index']);
  });

  it('clears prior conversation cache and message badge on session expiration or fresh login', async () => {
    storage.set(SESSION_TOKEN_KEY, 'expired');
    reply = (options) =>
      options.success({
        statusCode: 401,
        data: {
          error: {
            code: 'AUTH_INVALID_SESSION',
            message: '登录状态已失效',
            requestId: 'req-expired-badge',
          },
        },
      });
    const { guardVerifiedPage, sessionState, setSessionUser } = await import(
      '../miniprogram/state/session'
    );
    const { getRememberedConversation, rememberConversation } = await import(
      '../miniprogram/state/conversation-cache'
    );
    rememberConversation('old-user', { id: 'old-conversation' } as never);

    await guardVerifiedPage();

    expect(sessionState.user).toBeNull();
    expect(getRememberedConversation('old-user', 'old-conversation')).toBeNull();
    expect(removedBadgeIndices).toContain(2);

    removedBadgeIndices = [];
    rememberConversation('old-user', { id: 'old-conversation' } as never);
    setSessionUser({
      ...verifiedUser,
      id: '22222222-2222-4222-8222-222222222222',
      nickname: '王同学',
    });
    expect(getRememberedConversation('old-user', 'old-conversation')).toBeNull();
    expect(removedBadgeIndices).toContain(2);
  });

  it('propagates network errors so callers can show a retry state instead of redirecting', async () => {
    storage.set(SESSION_TOKEN_KEY, 'session-token');
    reply = (options) => options.fail?.();
    const { guardVerifiedPage } = await import('../miniprogram/state/session');

    const error = await guardVerifiedPage().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ name: 'ApiError', status: 0, code: 'NETWORK_ERROR' });
    expect(reLaunches).toEqual([]);
    expect(redirects).toEqual([]);
  });

  it('clears the previous user pending publish intent when switching accounts', async () => {
    const { setSessionUser } = await import('../miniprogram/state/session');
    const { createPublishIntentManager, publishIntentStorageKey } = await import(
      '../miniprogram/services/idempotency'
    );
    const adapter = {
      get: (key: string) => (typeof storage.get(key) === 'string' ? (storage.get(key) as string) : null),
      set: (key: string, value: string) => void storage.set(key, value),
      remove: (key: string) => void storage.delete(key),
    };
    const userB = { ...verifiedUser, id: '22222222-2222-4222-8222-222222222222', nickname: '王同学' };
    const payload = {
      category: 'TEXTBOOK' as const,
      title: '线性代数（第六版）',
      originalPriceCents: 4600,
      priceCents: 1800,
      conditionLevel: 'LIKE_NEW_80' as const,
      conditionNote: '封面有轻微使用痕迹，少量勾画，无缺页。',
      imageKeys: ['/uploads/listings/seller-1/a.jpg'],
    };
    const managerA = createPublishIntentManager({
      ownerId: verifiedUser.id,
      storage: adapter,
      generateKey: () => 'key-a',
    });
    const { createReservationIntentManager, reservationIntentStorageKey } = await import(
      '../miniprogram/services/reservation-idempotency'
    );
    const reservationManagerA = createReservationIntentManager({
      ownerId: verifiedUser.id,
      storage: adapter,
      generateKey: () => 'reservation-key-a',
    });
    setSessionUser(verifiedUser);
    managerA.prepare(payload);
    reservationManagerA.prepare({
      listingId: 'listing-1',
      slotStart: '2026-12-24T11:00:00.000Z',
      locationId: 'loc-1',
      note: '',
    });
    expect(storage.has(publishIntentStorageKey(verifiedUser.id))).toBe(true);
    expect(storage.has(reservationIntentStorageKey(verifiedUser.id))).toBe(true);

    setSessionUser(userB);
    expect(storage.has(publishIntentStorageKey(verifiedUser.id))).toBe(false);
    expect(storage.has(publishIntentStorageKey(userB.id))).toBe(false);
    expect(storage.has(reservationIntentStorageKey(verifiedUser.id))).toBe(false);
  });

  it('clears the current pending publish intent and auth return target on logout', async () => {
    const { setSessionUser, signOutAndGoLogin } = await import('../miniprogram/state/session');
    const { createPublishIntentManager, publishIntentStorageKey } = await import(
      '../miniprogram/services/idempotency'
    );
    const { AUTH_RETURN_TARGET_KEY, rememberAuthReturnTarget } = await import(
      '../miniprogram/state/auth-return'
    );
    const adapter = {
      get: (key: string) => (typeof storage.get(key) === 'string' ? (storage.get(key) as string) : null),
      set: (key: string, value: string) => void storage.set(key, value),
      remove: (key: string) => void storage.delete(key),
    };
    setSessionUser(verifiedUser);
    storage.set(SESSION_TOKEN_KEY, 'session-token');
    rememberAuthReturnTarget('/pages/detail/index?id=detail-9');
    createPublishIntentManager({
      ownerId: verifiedUser.id,
      storage: adapter,
      generateKey: () => 'key-logout',
    }).prepare({
      category: 'TEXTBOOK',
      title: '线性代数（第六版）',
      originalPriceCents: 4600,
      priceCents: 1800,
      conditionLevel: 'LIKE_NEW_80',
      conditionNote: '封面有轻微使用痕迹，少量勾画，无缺页。',
      imageKeys: ['/uploads/listings/seller-1/a.jpg'],
    });
    reply = (options) => options.success({ statusCode: 204, data: '' });

    await signOutAndGoLogin();

    expect(storage.has(SESSION_TOKEN_KEY)).toBe(false);
    expect(storage.has(publishIntentStorageKey(verifiedUser.id))).toBe(false);
    expect(storage.has(AUTH_RETURN_TARGET_KEY)).toBe(false);
    expect(reLaunches).toEqual(['/pages/index/index']);
  });

  it('clears the previous user pending intents when a 401 invalidates the session automatically', async () => {
    const { setSessionUser, guardVerifiedPage } = await import('../miniprogram/state/session');
    const { createPublishIntentManager, publishIntentStorageKey } = await import('../miniprogram/services/idempotency');
    const { createReservationIntentManager, reservationIntentStorageKey } = await import('../miniprogram/services/reservation-idempotency');
    const { createReportIntentManager, reportIntentStorageKey } = await import('../miniprogram/services/report-idempotency');
    const adapter = {
      get: (key: string) => (typeof storage.get(key) === 'string' ? (storage.get(key) as string) : null),
      set: (key: string, value: string) => void storage.set(key, value),
      remove: (key: string) => void storage.delete(key),
    };
    setSessionUser(verifiedUser);
    storage.set(SESSION_TOKEN_KEY, 'expired-token');
    createPublishIntentManager({ ownerId: verifiedUser.id, storage: adapter, generateKey: () => 'key-401' }).prepare({
      category: 'TEXTBOOK', title: '线性代数（第六版）', originalPriceCents: 4600, priceCents: 1800,
      conditionLevel: 'LIKE_NEW_80', conditionNote: '封面有轻微使用痕迹，少量勾画，无缺页。', imageKeys: ['/uploads/listings/seller-1/a.jpg'],
    });
    createReservationIntentManager({ ownerId: verifiedUser.id, storage: adapter, generateKey: () => 'reservation-key-401' }).prepare({
      listingId: 'listing-1', slotStart: '2026-12-24T11:00:00.000Z', locationId: 'loc-1', note: '',
    });
    createReportIntentManager({ ownerId: verifiedUser.id, storage: adapter, generateKey: () => 'report-key-401' }).prepare({
      targetType: 'LISTING', targetId: 'listing-1', reasonCode: 'OTHER', detail: '会话过期后不应保留举报草稿',
    });
    expect(storage.has(publishIntentStorageKey(verifiedUser.id))).toBe(true);
    expect(storage.has(reservationIntentStorageKey(verifiedUser.id))).toBe(true);
    expect(storage.has(reportIntentStorageKey(verifiedUser.id))).toBe(true);
    reply = (options) => options.success({ statusCode: 401, data: { error: { code: 'AUTH_INVALID_SESSION', message: '会话失效', requestId: 'rid-401' } } });

    await guardVerifiedPage();

    expect(storage.has(publishIntentStorageKey(verifiedUser.id))).toBe(false);
    expect(storage.has(reservationIntentStorageKey(verifiedUser.id))).toBe(false);
    expect(storage.has(reportIntentStorageKey(verifiedUser.id))).toBe(false);
  });
});
