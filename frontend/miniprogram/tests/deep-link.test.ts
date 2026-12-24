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
  data: { user: unknown; loading: boolean; feedback: string; studentId: string; password: string };
  setData(patch: Record<string, unknown>): void;
  onStudentIdInput(event: { detail: { value: string } }): void;
  onPasswordInput(event: { detail: { value: string } }): void;
  onLoginTap(): Promise<void>;
}

interface VerificationPage {
  data: {
    user: { nickname: string; campusVerificationStatus: string } | null;
    statusLabel: string;
    loading: boolean;
    feedback: string;
  };
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: unknown;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const pending = {
  id: '22222222-2222-4222-8222-222222222222',
  nickname: '新同学',
  avatarKey: 'avatar_default',
  campusVerificationStatus: 'PENDING',
  status: 'ACTIVE',
  studentIdMasked: '2024****01',
};
const verified = { ...pending, campusVerificationStatus: 'VERIFIED' };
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

describe('safe deep-link return across login and pending review', () => {
  it('returns from an unauthenticated detail deep link after login when the account is verified, then consumes it', async () => {
    const detail = createPage(definitions[0] as DetailPage);
    const login = createPage(definitions[1] as LoginPage);
    const target = `/pages/detail/index?id=${detailId}`;
    reply = (request) => {
      if (request.url.endsWith('/auth/login')) {
        request.success({
          statusCode: 200,
          data: { data: { token: 'candidate-token', user: verified, nextStep: 'home' } },
        });
      } else if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: verified } });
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

    login.onStudentIdInput({ detail: { value: '20230002' } });
    login.onPasswordInput({ detail: { value: 'Shuxiang2026' } });
    await login.onLoginTap();

    expect(reLaunches).toEqual(['/pages/index/index', target]);
    expect(storage.has('shuxiang.auth.return-target')).toBe(false);

    await detail.onShow();
    expect(detail.data.listing).toMatchObject({ title: returnedDetail.title });
    expect(storage.has('shuxiang.auth.return-target')).toBe(false);
  });

  it('keeps the deep link while pending review and consumes it once the account becomes verified', async () => {
    const detail = createPage(definitions[0] as DetailPage);
    const login = createPage(definitions[1] as LoginPage);
    const verification = createPage(definitions[2] as VerificationPage);
    const target = `/pages/detail/index?id=${detailId}`;
    let approved = false;
    reply = (request) => {
      if (request.url.endsWith('/auth/login')) {
        request.success({
          statusCode: 200,
          data: { data: { token: 'pending-token', user: pending, nextStep: 'verification' } },
        });
      } else if (request.url.endsWith('/verification/status')) {
        request.success({
          statusCode: 200,
          data: { data: { status: approved ? 'VERIFIED' : 'PENDING', driver: 'manual', latest: null } },
        });
      } else if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: approved ? verified : pending } });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };

    detail.onLoad({ id: detailId });
    await detail.onShow();
    expect(storage.get('shuxiang.auth.return-target')).toBe(target);

    login.onStudentIdInput({ detail: { value: '20240001' } });
    login.onPasswordInput({ detail: { value: 'Shuxiang2026' } });
    await login.onLoginTap();
    expect(reLaunches).toEqual(['/pages/index/index', '/pages/verification/index']);
    expect(storage.get('shuxiang.auth.return-target')).toBe(target);

    await verification.onShow();
    expect(verification.data).toMatchObject({ statusLabel: '审核中', loading: false });
    expect(storage.get('shuxiang.auth.return-target')).toBe(target);

    approved = true;
    await verification.onShow();
    expect(reLaunches).toEqual([
      '/pages/index/index',
      '/pages/verification/index',
      target,
    ]);
    expect(storage.has('shuxiang.auth.return-target')).toBe(false);
  });
});
