import { beforeEach, describe, expect, it, vi } from 'vitest';

interface PageInstance {
  data: {
    user: { nickname: string; campusVerificationStatus: string } | null;
    studentId: string;
    password: string;
    showPassword: boolean;
    loading: boolean;
    feedback: string;
    feedbackKind: 'success' | 'error' | '';
    studentIdError: string;
    passwordError: string;
  };
  setData(patch: Record<string, unknown>): void;
  onLoad(): Promise<void>;
  onStudentIdInput(event: { detail: { value: string } }): void;
  onPasswordInput(event: { detail: { value: string } }): void;
  onTogglePassword(): void;
  onLoginTap(): Promise<void>;
  onRegisterTap(): void;
  onForgotPasswordTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: { studentId?: string; password?: string };
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const verifiedUser = {
  id: '11111111-1111-4111-8111-111111111111',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
  studentIdMasked: '2023****02',
};

let pageDefinition: Omit<PageInstance, 'data' | 'setData'> & { data: PageInstance['data'] };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let reLaunches: string[];
let navigations: string[];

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
  navigations = [];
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
    navigateTo: ({ url }: { url: string }) => navigations.push(url),
  };
  await import('../miniprogram/pages/index/index');
});

describe('miniprogram student-id login page', () => {
  it('logs in with normalized student id + password and routes to home', async () => {
    reply = (request) =>
      request.success({
        statusCode: 200,
        data: { data: { token: 'page-token', user: verifiedUser, nextStep: 'home' } },
      });
    const page = createPage();
    page.onStudentIdInput({ detail: { value: ' 20230 002 ' } });
    page.onPasswordInput({ detail: { value: 'Shuxiang2026' } });
    page.onTogglePassword();
    expect(page.data.showPassword).toBe(true);

    await page.onLoginTap();

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('http://127.0.0.1:3000/api/v1/auth/login');
    expect(requests[0].data).toEqual({ studentId: '20230002', password: 'Shuxiang2026' });
    expect(storage.get('shuxiang.session.token')).toBe('page-token');
    expect(reLaunches).toEqual(['/pages/home/index']);
    expect(page.data.password).toBe('');
  });

  it('validates fields locally before calling the backend', async () => {
    const page = createPage();
    page.onStudentIdInput({ detail: { value: '12' } });
    await page.onLoginTap();
    expect(requests).toHaveLength(0);
    expect(page.data.studentIdError).toBe('请输入正确的学号');
    expect(page.data.passwordError).toBe('请输入密码');
  });

  it('shows a uniform credential error without leaking account existence', async () => {
    reply = (request) =>
      request.success({
        statusCode: 401,
        data: { error: { code: 'AUTH_INVALID_CREDENTIALS', message: '学号或密码不正确', requestId: 'r1' } },
      });
    const page = createPage();
    page.onStudentIdInput({ detail: { value: '20230002' } });
    page.onPasswordInput({ detail: { value: 'WrongPass2026' } });
    await page.onLoginTap();
    expect(page.data.feedback).toBe('学号或密码不正确');
    expect(page.data.feedbackKind).toBe('error');
    expect(page.data.loading).toBe(false);
    expect(page.data.studentId).toBe('20230002');
    expect(storage.has('shuxiang.session.token')).toBe(false);
  });

  it('surfaces account lock time from the backend', async () => {
    reply = (request) =>
      request.success({
        statusCode: 429,
        data: {
          error: { code: 'AUTH_ACCOUNT_LOCKED', message: '尝试次数过多，请 14:32 后再试', requestId: 'r2' },
        },
      });
    const page = createPage();
    page.onStudentIdInput({ detail: { value: '20230002' } });
    page.onPasswordInput({ detail: { value: 'Shuxiang2026' } });
    await page.onLoginTap();
    expect(page.data.feedback).toBe('尝试次数过多，请 14:32 后再试');
    expect(page.data.password).toBe('Shuxiang2026');
  });

  it('shows a recoverable error instead of throwing when wx.request fails', async () => {
    reply = (request) => request.fail(new Error('offline'));
    const page = createPage();
    page.onStudentIdInput({ detail: { value: '20230002' } });
    page.onPasswordInput({ detail: { value: 'Shuxiang2026' } });
    await page.onLoginTap();
    expect(page.data.feedbackKind).toBe('error');
    expect(page.data.feedback).toContain('无法连接后端服务');
    expect(page.data.loading).toBe(false);
  });

  it('restores a valid session and redirects instead of showing the form', async () => {
    storage.set('shuxiang.session.token', 'existing-token');
    reply = (request) => {
      expect(request.url).toBe('http://127.0.0.1:3000/api/v1/me');
      request.success({ statusCode: 200, data: { data: verifiedUser } });
    };
    const page = createPage();
    await page.onLoad();
    expect(reLaunches).toEqual(['/pages/home/index']);
  });

  it('navigates to register and forgot-password pages without any demo entries', () => {
    const page = createPage();
    expect(page.data).not.toHaveProperty('demoAccounts');
    page.onRegisterTap();
    page.onForgotPasswordTap();
    expect(navigations).toEqual(['/pages/register/index', '/pages/forgot-password/index']);
  });
});
