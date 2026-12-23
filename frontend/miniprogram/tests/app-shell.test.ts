import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicUser } from '../miniprogram/services/api-client';

interface AppDefinition {
  onShow(): Promise<void> | void;
  onHide(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const verifiedUser: PublicUser = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};

let definition: AppDefinition;
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let setBadge: ReturnType<typeof vi.fn>;
let removeBadge: ReturnType<typeof vi.fn>;

async function loadApp(): Promise<AppDefinition> {
  (globalThis as Record<string, unknown>).App = (value: AppDefinition) => {
    definition = value;
  };
  await import('../miniprogram/app');
  return definition;
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  storage.clear();
  requests = [];
  setBadge = vi.fn();
  removeBadge = vi.fn();
  reply = () => {
    throw new Error('Unexpected request');
  };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => {
      requests.push(options);
      reply(options);
    },
    setTabBarBadge: setBadge,
    removeTabBarBadge: removeBadge,
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('app foreground message badge refresh', () => {
  it('clears the messages tab badge without any request when no token exists', async () => {
    const app = await loadApp();

    await app.onShow();

    expect(requests).toEqual([]);
    expect(removeBadge).toHaveBeenCalledWith(expect.objectContaining({ index: 2 }));
    expect(setBadge).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fetches only limit=1 conversations for a known verified user and applies meta.totalUnread', async () => {
    storage.set('shuxiang.session.token', 'verified-token');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser(verifiedUser);
    setBadge.mockClear();
    removeBadge.mockClear();
    reply = (request) => {
      expect(request).toMatchObject({
        method: 'GET',
        url: 'http://127.0.0.1:3000/api/v1/conversations?limit=1',
        header: { Authorization: 'Bearer verified-token' },
      });
      request.success({
        statusCode: 200,
        data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 7 } },
      });
    };
    const app = await loadApp();

    await app.onShow();

    expect(requests.map((request) => request.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/conversations?limit=1',
    ]);
    expect(setBadge).toHaveBeenCalledWith(expect.objectContaining({ index: 2, text: '7' }));
    expect(removeBadge).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('loads /me once on a cold token when no session summary is in memory, then refreshes the badge', async () => {
    storage.set('shuxiang.session.token', 'cold-token');
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: verifiedUser } });
      } else if (request.url.endsWith('/conversations?limit=1')) {
        request.success({
          statusCode: 200,
          data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 0 } },
        });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const app = await loadApp();

    await app.onShow();

    expect(requests.map((request) => request.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/me',
      'http://127.0.0.1:3000/api/v1/conversations?limit=1',
    ]);
    expect(removeBadge).toHaveBeenCalledWith(expect.objectContaining({ index: 2 }));
    expect(setBadge).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the badge and skips conversation requests for an unverified session', async () => {
    storage.set('shuxiang.session.token', 'pending-token');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser({ ...verifiedUser, campusVerificationStatus: 'PENDING' });
    setBadge.mockClear();
    removeBadge.mockClear();
    const app = await loadApp();

    await app.onShow();

    expect(requests).toEqual([]);
    expect(removeBadge).toHaveBeenCalledWith(expect.objectContaining({ index: 2 }));
    expect(setBadge).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stays silent and does not schedule timers when the foreground refresh fails', async () => {
    storage.set('shuxiang.session.token', 'verified-token');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser(verifiedUser);
    setBadge.mockClear();
    removeBadge.mockClear();
    reply = (request) => request.fail({ errMsg: 'request:fail timeout' });
    const app = await loadApp();

    await expect(app.onShow()).resolves.toBeUndefined();

    expect(requests).toHaveLength(1);
    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores an older account conversations response after a newer login takes over the badge', async () => {
    storage.set('shuxiang.session.token', 'token-a');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser(verifiedUser);
    setBadge.mockClear();
    removeBadge.mockClear();
    const pending: RequestOptions[] = [];
    reply = (request) => pending.push(request);
    const app = await loadApp();

    const running = app.onShow();
    expect(pending).toHaveLength(1);
    expect(pending[0].header.Authorization).toBe('Bearer token-a');
    storage.set('shuxiang.session.token', 'token-b');
    setSessionUser({ ...verifiedUser, id: 'buyer-b', nickname: '王同学' });
    setBadge.mockClear();
    removeBadge.mockClear();

    pending[0].success({
      statusCode: 200,
      data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 9 } },
    });
    await running;

    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
  });

  it('invalidates an in-flight badge refresh when the app goes to background', async () => {
    storage.set('shuxiang.session.token', 'verified-token');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser(verifiedUser);
    setBadge.mockClear();
    removeBadge.mockClear();
    const pending: RequestOptions[] = [];
    reply = (request) => pending.push(request);
    const app = await loadApp();

    const running = app.onShow();
    expect(pending).toHaveLength(1);
    app.onHide();
    pending[0].success({
      statusCode: 200,
      data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 6 } },
    });
    await running;

    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets only the newest overlapping foreground refresh update the tab badge', async () => {
    storage.set('shuxiang.session.token', 'verified-token');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser(verifiedUser);
    setBadge.mockClear();
    removeBadge.mockClear();
    const pending: RequestOptions[] = [];
    reply = (request) => pending.push(request);
    const app = await loadApp();

    const older = app.onShow();
    const newer = app.onShow();
    expect(pending).toHaveLength(2);
    pending[1].success({
      statusCode: 200,
      data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 2 } },
    });
    await newer;
    expect(setBadge).toHaveBeenCalledWith(expect.objectContaining({ index: 2, text: '2' }));
    setBadge.mockClear();

    pending[0].success({
      statusCode: 200,
      data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 9 } },
    });
    await older;

    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
  });

  it('drops a cold-start /me response from the previous token before requesting conversations', async () => {
    storage.set('shuxiang.session.token', 'cold-a');
    setBadge.mockClear();
    removeBadge.mockClear();
    const pending: RequestOptions[] = [];
    reply = (request) => pending.push(request);
    const app = await loadApp();

    const running = app.onShow();
    expect(pending.map((request) => request.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/me',
    ]);
    storage.set('shuxiang.session.token', 'token-b');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser({ ...verifiedUser, id: 'buyer-b', nickname: '王同学' });
    setBadge.mockClear();
    removeBadge.mockClear();

    pending[0].success({ statusCode: 200, data: { data: verifiedUser } });
    await running;

    expect(requests.map((request) => request.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/me',
    ]);
    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
  });
});
