import { beforeEach, describe, expect, it, vi } from 'vitest';

interface DetailPage {
  data: {
    listingId: string;
    loading: boolean;
    error: string;
    listing: { title: string } | null;
  };
  setData(patch: Record<string, unknown>): void;
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
}

interface LoginPage {
  data: { user: unknown; loading: boolean; feedback: string };
  setData(patch: Record<string, unknown>): void;
  performLogin(code: string): Promise<void>;
}

interface VerificationPage {
  data: {
    user: { nickname: string } | null;
    canRedeem: boolean;
    statusLabel: string;
    inviteCode: string;
  };
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onInviteInput(event: { detail: { value: string } }): void;
  onRedeemTap(): Promise<void>;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: unknown;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const unverified = {
  id: '22222222-2222-4222-8222-222222222222',
  nickname: '新同学',
  avatarKey: 'avatar_default',
  campusVerificationStatus: 'UNVERIFIED',
  status: 'ACTIVE',
};
const verified = { ...unverified, campusVerificationStatus: 'VERIFIED' };
const detailId = 'a0000001-0000-4000-8000-000000000001';
const returnedDetail = {
  id: detailId,
  category: 'TEXTBOOK',
  title: '高等数学（第七版）上册',
  author: '同济大学数学系',
  originalPriceCents: 6800,
  priceCents: 2800,
  conditionLevel: 'LIKE_NEW_90',
  conditionNote: '仅前两章有少量铅笔标注，无缺页，封面九成新。',
  status: 'ON_SALE',
  firstPublishedAt: '2026-12-22T05:00:00.000Z',
  createdAt: '2026-12-22T06:00:00.000Z',
  updatedAt: '2026-12-22T06:00:00.000Z',
  coverPlaceholder: 'cover_textbook',
  seller: {
    id: 'seller-1',
    nickname: '林同学',
    avatarKey: 'avatar_leaf',
    verified: true,
    completedDeals: 0,
  },
};

let storage: Map<string, unknown>;
let definitions: unknown[];
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let reLaunches: string[];

function createPage<T extends { data: object; setData(patch: Record<string, unknown>): void }>(
  definition: T,
): T {
  const page = Object.create(definition as object) as T;
  page.data = { ...definition.data } as T['data'];
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  storage = new Map();
  definitions = [];
  requests = [];
  reLaunches = [];
  reply = () => {
    throw new Error('Unexpected request');
  };
  (globalThis as Record<string, unknown>).Page = (definition: unknown) => {
    definitions.push(definition);
  };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => {
      requests.push(options);
      reply(options);
    },
    reLaunch: ({ url }: { url: string }) => reLaunches.push(url),
    redirectTo: vi.fn(),
    navigateTo: vi.fn(),
    switchTab: vi.fn(),
    showToast: vi.fn(),
  };
  await import('../miniprogram/pages/detail/index');
  await import('../miniprogram/pages/index/index');
  await import('../miniprogram/pages/verification/index');
});

describe('safe deep-link return across login and verification', () => {
  it('returns from an unauthenticated detail deep link only after login and invite verification, then consumes it', async () => {
    const detail = createPage(definitions[0] as DetailPage);
    const login = createPage(definitions[1] as LoginPage);
    const verification = createPage(definitions[2] as VerificationPage);
    const target = `/pages/detail/index?id=${detailId}`;
    let redeemed = false;
    reply = (request) => {
      if (request.url.endsWith('/auth/wechat-login')) {
        request.success({
          statusCode: 200,
          data: { data: { token: 'candidate-token', user: unverified, nextStep: 'verification' } },
        });
      } else if (request.url.endsWith('/verification/status')) {
        request.success({
          statusCode: 200,
          data: { data: { status: 'UNVERIFIED', driver: 'invite', latest: null } },
        });
      } else if (request.url.endsWith('/invite-codes/redeem')) {
        redeemed = true;
        request.success({
          statusCode: 200,
          data: { data: { status: 'VERIFIED', method: 'INVITE' } },
        });
      } else if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: redeemed ? verified : unverified } });
      } else if (request.url.endsWith(`/listings/${detailId}`)) {
        request.success({ statusCode: 200, data: { data: returnedDetail } });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };

    detail.onLoad({ id: detailId });
    await detail.onShow();
    expect(reLaunches).toEqual(['/pages/index/index']);
    expect(storage.get('shuxiang.auth.return-target')).toBe(target);

    await login.performLogin('demo-new');
    expect(reLaunches).toEqual(['/pages/index/index', '/pages/verification/index']);
    expect(storage.get('shuxiang.auth.return-target')).toBe(target);

    await verification.onShow();
    expect(verification.data).toMatchObject({ canRedeem: true, statusLabel: '未认证' });
    verification.onInviteInput({ detail: { value: 'SHUXIANG-DEMO-2026' } });
    await verification.onRedeemTap();

    expect(reLaunches).toEqual([
      '/pages/index/index',
      '/pages/verification/index',
      target,
    ]);
    expect(storage.has('shuxiang.auth.return-target')).toBe(false);

    await detail.onShow();
    expect(detail.data.listing).toMatchObject({ title: returnedDetail.title });
    expect(storage.has('shuxiang.auth.return-target')).toBe(false);
  });

  it('returns directly to the deep link after login for an already verified account', async () => {
    const detail = createPage(definitions[0] as DetailPage);
    const login = createPage(definitions[1] as LoginPage);
    const target = `/pages/detail/index?id=${detailId}`;
    reply = (request) => {
      if (request.url.endsWith('/auth/wechat-login')) {
        request.success({
          statusCode: 200,
          data: { data: { token: 'buyer-token', user: verified, nextStep: 'home' } },
        });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };

    detail.onLoad({ id: detailId });
    await detail.onShow();
    expect(storage.get('shuxiang.auth.return-target')).toBe(target);

    await login.performLogin('demo-buyer');

    expect(reLaunches).toEqual(['/pages/index/index', target]);
    expect(storage.has('shuxiang.auth.return-target')).toBe(false);
  });
});
