import { beforeEach, describe, expect, it, vi } from 'vitest';

interface ProfileData {
  userView: {
    nickname: string;
    avatar: string;
    verificationLabel: string;
    accountLabel: string;
  } | null;
  banned: boolean;
  loading: boolean;
  error: string;
  loggingOut: boolean;
}

interface ProfilePageInstance {
  data: ProfileData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onRetryTap(): Promise<void>;
  onLogoutTap(): Promise<void>;
  onMyListingsTap(): void;
  onReservationsTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const buyer = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};
let definition: Omit<ProfilePageInstance, 'data' | 'setData'> & { data: ProfileData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigation: string[];

function createPage(): ProfilePageInstance {
  const page = Object.create(definition) as ProfilePageInstance;
  page.data = { ...definition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'buyer-token');
  requests = [];
  navigation = [];
  reply = () => {
    throw new Error('Unexpected request');
  };
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => {
    definition = value;
  };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => {
      requests.push(options);
      reply(options);
    },
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
    redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`),
  };
  await import('../miniprogram/pages/profile/index');
});

describe('profile / verification summary page', () => {
  it('loads the current user through /me and exposes management/placeholder entries', async () => {
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: buyer } });
      } else if (request.url.includes('/me/reservations?role=seller&limit=1')) {
        request.success({
          statusCode: 200,
          data: { data: { items: [], nextCursor: null }, meta: { role: 'seller', pendingCount: 2 } },
        });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();

    await page.onShow();

    expect(requests[0]).toMatchObject({
      url: 'http://127.0.0.1:3000/api/v1/me',
      header: { Authorization: 'Bearer buyer-token' },
    });
    expect(page.data).toMatchObject({
      loading: false,
      error: '',
      banned: false,
      pendingReservationCount: 2,
      userView: {
        nickname: '陈同学',
        avatar: '/assets/avatars/avatar_sun.png',
        verificationLabel: '已认证',
        accountLabel: '正常',
      },
    });
    page.onMyListingsTap();
    page.onReservationsTap();
    expect(navigation).toEqual([
      'navigate:/pages/my-listings/index',
      'navigate:/pages/reservations/index',
    ]);
  });

  it('marks a banned verified account as read-only', async () => {
    reply = (request) =>
      request.success({ statusCode: 200, data: { data: { ...buyer, status: 'BANNED' } } });
    const page = createPage();
    await page.onShow();

    expect(page.data).toMatchObject({
      banned: true,
      userView: { verificationLabel: '已认证', accountLabel: '已封禁' },
    });
  });

  it('surfaces a load failure with a working retry', async () => {
    let attempt = 0;
    reply = (request) => {
      attempt += 1;
      if (attempt === 1) {
        request.fail();
      } else {
        request.success({ statusCode: 200, data: { data: buyer } });
      }
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.loading).toBe(false);
    expect(page.data.error).toContain('无法连接后端服务');
    expect(page.data.userView).toBeNull();

    await page.onRetryTap();
    expect(page.data.error).toBe('');
    expect(page.data.userView?.nickname).toBe('陈同学');
  });

  it('clears the local token and returns to login even when logout request fails', async () => {
    reply = (request) => request.fail();
    const page = createPage();
    page.data.userView = {
      nickname: '陈同学',
      avatar: '/assets/avatars/avatar_sun.png',
      verificationLabel: '已认证',
      accountLabel: '正常',
    };

    await page.onLogoutTap();

    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(page.data).toMatchObject({ userView: null, loggingOut: false });
    expect(navigation).toContain('reLaunch:/pages/index/index');
  });
});
