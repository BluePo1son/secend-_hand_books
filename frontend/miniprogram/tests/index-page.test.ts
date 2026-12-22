import { beforeEach, describe, expect, it, vi } from 'vitest';

interface PageInstance {
  data: {
    user: { nickname: string; campusVerificationStatus: string } | null;
    verificationLabel: string;
    loading: boolean;
    feedback: string;
    feedbackKind: 'success' | 'error' | '';
  };
  setData(patch: Record<string, unknown>): void;
  onLoad(): Promise<void>;
  onLoginTap(): Promise<void>;
  onLogoutTap(): Promise<void>;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: { code?: string };
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  nickname: '书巷同学',
  avatarKey: 'avatar_default',
  campusVerificationStatus: 'UNVERIFIED',
  status: 'ACTIVE',
};

let pageDefinition: Omit<PageInstance, 'data' | 'setData'> & { data: PageInstance['data'] };
const storage = new Map<string, unknown>();
let requests: RequestOptions[] = [];
let reply: (request: RequestOptions) => void;

function createPage(): PageInstance {
  const page = Object.create(pageDefinition) as PageInstance;
  page.data = { ...pageDefinition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  requests = [];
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
  };
  await import('../miniprogram/pages/index/index');
});

describe('miniprogram index page + wx adapters', () => {
  it('runs the simulated login through Page handlers, wx.request, and wx storage', async () => {
    reply = (request) =>
      request.success({
        statusCode: 200,
        data: { data: { token: 'page-token', user, nextStep: 'verification' } },
      });
    const page = createPage();

    await page.onLoginTap();

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('http://127.0.0.1:3000/api/v1/auth/wechat-login');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].data?.code).toMatch(/^dev-miniprogram-/);
    expect(requests[0].header).toMatchObject({ 'content-type': 'application/json' });
    expect(storage.get('shuxiang.session.token')).toBe('page-token');
    expect(page.data).toMatchObject({
      user,
      verificationLabel: '未认证（后续里程碑开放）',
      loading: false,
      feedbackKind: 'success',
    });
  });

  it('restores the saved session with /me and clears it through the logout handler', async () => {
    storage.set('shuxiang.session.token', 'restored-token');
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        expect(request.header.Authorization).toBe('Bearer restored-token');
        request.success({ statusCode: 200, data: { data: user } });
      } else if (request.url.endsWith('/auth/logout')) {
        expect(request.header.Authorization).toBe('Bearer restored-token');
        request.success({ statusCode: 204, data: '' });
      } else {
        throw new Error(`Unexpected URL ${request.url}`);
      }
    };
    const page = createPage();

    await page.onLoad();
    expect(page.data.user).toEqual(user);

    await page.onLogoutTap();
    expect(requests.map((request) => request.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/me',
      'http://127.0.0.1:3000/api/v1/auth/logout',
    ]);
    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(page.data).toMatchObject({ user: null, loading: false, feedbackKind: 'success' });
  });

  it('shows a recoverable error instead of throwing when wx.request fails', async () => {
    reply = (request) => request.fail({ errMsg: 'request:fail' });
    const page = createPage();

    await page.onLoginTap();

    expect(page.data).toMatchObject({ user: null, loading: false, feedbackKind: 'error' });
    expect(page.data.feedback).toContain('无法连接后端服务');
  });
});
