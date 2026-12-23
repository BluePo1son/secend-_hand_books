import { beforeEach, describe, expect, it, vi } from 'vitest';

interface PageInstance {
  data: {
    user: { nickname: string; campusVerificationStatus: string } | null;
    verificationLabel: string;
    loading: boolean;
    feedback: string;
    feedbackKind: 'success' | 'error' | '';
    showDemo: boolean;
    demoAccounts: readonly { code: string }[];
    demoInviteCode: string;
  };
  setData(patch: Record<string, unknown>): void;
  onLoad(): Promise<void>;
  onLoginTap(): Promise<void>;
  onDemoLoginTap(event: { currentTarget: { dataset: { code?: string } } }): Promise<void>;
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
  nickname: '新同学',
  avatarKey: 'avatar_default',
  campusVerificationStatus: 'UNVERIFIED',
  status: 'ACTIVE',
};
const verifiedUser = {
  ...user,
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
};

let pageDefinition: Omit<PageInstance, 'data' | 'setData'> & { data: PageInstance['data'] };
const storage = new Map<string, unknown>();
let requests: RequestOptions[] = [];
let reply: (request: RequestOptions) => void;
let reLaunches: string[];
let redirects: string[];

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
  reLaunches = [];
  redirects = [];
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
    reLaunch: ({ url }: { url: string }) => {
      reLaunches.push(url);
    },
    redirectTo: ({ url }: { url: string }) => {
      redirects.push(url);
    },
  };
  await import('../miniprogram/pages/index/index');
});

describe('miniprogram login page', () => {
  it('shows local-only demo accounts and logs in with a selected demo code', async () => {
    reply = (request) =>
      request.success({
        statusCode: 200,
        data: { data: { token: 'page-token', user: verifiedUser, nextStep: 'home' } },
      });
    const page = createPage();
    expect(page.data.showDemo).toBe(true);
    expect(page.data.demoAccounts.map((item) => item.code)).toEqual([
      'demo-buyer',
      'demo-seller',
      'demo-new',
    ]);

    await page.onDemoLoginTap({ currentTarget: { dataset: { code: 'demo-buyer' } } });

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('http://127.0.0.1:3000/api/v1/auth/wechat-login');
    expect(requests[0].data?.code).toBe('demo-buyer');
    expect(storage.get('shuxiang.session.token')).toBe('page-token');
    expect(page.data).toMatchObject({
      user: verifiedUser,
      verificationLabel: '已认证',
      loading: false,
      feedbackKind: 'success',
    });
    expect(reLaunches).toEqual(['/pages/home/index']);
  });

  it('keeps the M1 simulated new-user login and routes unverified users to verification', async () => {
    reply = (request) =>
      request.success({
        statusCode: 200,
        data: { data: { token: 'new-token', user, nextStep: 'verification' } },
      });
    const page = createPage();

    await page.onLoginTap();

    expect(requests).toHaveLength(1);
    expect(requests[0].data?.code).toMatch(/^dev-miniprogram-/);
    expect(storage.get('shuxiang.session.token')).toBe('new-token');
    expect(page.data.verificationLabel).toBe('未认证');
    expect(reLaunches).toEqual(['/pages/verification/index']);
  });

  it('restores a saved session with /me and chooses the next page', async () => {
    storage.set('shuxiang.session.token', 'restored-token');
    reply = (request) => {
      expect(request.url).toBe('http://127.0.0.1:3000/api/v1/me');
      expect(request.header.Authorization).toBe('Bearer restored-token');
      request.success({ statusCode: 200, data: { data: verifiedUser } });
    };
    const page = createPage();

    await page.onLoad();

    expect(page.data.user).toEqual(verifiedUser);
    expect(reLaunches).toEqual(['/pages/home/index']);
  });

  it('revokes the session on logout and returns to login even if the network fails', async () => {
    storage.set('shuxiang.session.token', 'restored-token');
    const page = createPage();
    page.data.user = verifiedUser;
    reply = (request) => {
      expect(request.url).toBe('http://127.0.0.1:3000/api/v1/auth/logout');
      expect(request.header.Authorization).toBe('Bearer restored-token');
      request.fail({ errMsg: 'request:fail' });
    };

    await page.onLogoutTap();

    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(page.data.user).toBeNull();
    expect(reLaunches).toEqual(['/pages/index/index']);
  });

  it('shows a recoverable error instead of throwing when wx.request fails', async () => {
    reply = (request) => request.fail({ errMsg: 'request:fail' });
    const page = createPage();

    await page.onLoginTap();

    expect(page.data).toMatchObject({ user: null, loading: false, feedbackKind: 'error' });
    expect(page.data.feedback).toContain('无法连接后端服务');
    expect(reLaunches).toEqual([]);
  });
});
