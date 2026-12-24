import { beforeEach, describe, expect, it, vi } from 'vitest';

interface VerificationPageData {
  user: { nickname: string; campusVerificationStatus: string; status: string } | null;
  statusLabel: string;
  latestReason: string;
  latestSubmittedAt: string;
  loading: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
}

interface VerificationPageInstance {
  data: VerificationPageData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onRetryTap(): Promise<void>;
  onLogoutTap(): Promise<void>;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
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

let pageDefinition: Omit<VerificationPageInstance, 'data' | 'setData'> & {
  data: VerificationPageData;
};
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let reLaunches: string[];

function createPage(): VerificationPageInstance {
  const page = Object.create(pageDefinition) as VerificationPageInstance;
  page.data = { ...pageDefinition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'pending-token');
  requests = [];
  reLaunches = [];
  reply = () => {
    throw new Error('Unexpected request');
  };
  (globalThis as Record<string, unknown>).Page = (definition: typeof pageDefinition) => {
    pageDefinition = definition;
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
    redirectTo: ({ url }: { url: string }) => reLaunches.push(url),
  };
  reply = (request) => {
    if (request.url.endsWith('/me')) {
      request.success({ statusCode: 200, data: { data: pending } });
    } else if (request.url.endsWith('/verification/status')) {
      request.success({
        statusCode: 200,
        data: {
          data: {
            status: 'PENDING',
            driver: 'manual',
            latest: {
              id: 'v1',
              method: 'MANUAL',
              status: 'PENDING',
              decisionReason: '材料需补充',
              submittedAt: '2026-12-24T02:00:00.000Z',
              reviewedAt: null,
            },
          },
        },
      });
    } else {
      throw new Error(`Unexpected ${request.url}`);
    }
  };
  await import('../miniprogram/pages/verification/index');
});

describe('pending verification fallback page', () => {
  it('shows only progress, reason and logout for a pending account', async () => {
    const page = createPage();
    await page.onShow();
    expect(requests.map((request) => request.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/me',
      'http://127.0.0.1:3000/api/v1/verification/status',
    ]);
    expect(page.data).toMatchObject({
      statusLabel: '审核中',
      latestReason: '材料需补充',
      loading: false,
    });
    expect(page.data).not.toHaveProperty('canRedeem');
    expect(page.data).not.toHaveProperty('inviteCode');
  });

  it('redirects verified accounts straight to the post-auth target', async () => {
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: verified } });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();
    await page.onShow();
    expect(reLaunches).toEqual(['/pages/home/index']);
  });

  it('logs out and clears the local token', async () => {
    reply = (request) => {
      if (request.url.endsWith('/auth/logout')) {
        request.success({ statusCode: 204, data: null });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();
    await page.onLogoutTap();
    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(reLaunches).toEqual(['/pages/index/index']);
  });

  it('sends unauthenticated visitors back to login', async () => {
    storage.clear();
    const page = createPage();
    await page.onShow();
    expect(requests).toHaveLength(0);
    expect(reLaunches).toEqual(['/pages/index/index']);
  });
});
