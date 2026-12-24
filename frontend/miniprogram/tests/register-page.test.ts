import { beforeEach, describe, expect, it, vi } from 'vitest';

interface RegisterData {
  step: 1 | 2;
  studentId: string;
  verifying: boolean;
  verifyMessage: string;
  studentIdError: string;
  verifyAction: '' | 'login' | 'retry';
  verificationTicket: string;
  verifiedStudentId: string;
  password: string;
  confirmPassword: string;
  nickname: string;
  showPassword: boolean;
  agreeTerms: boolean;
  submitting: boolean;
  passwordError: string;
  confirmError: string;
  nicknameError: string;
  feedback: string;
}

interface RegisterInstance {
  data: RegisterData;
  setData(patch: Record<string, unknown>): void;
  onStudentIdInput(event: { detail: { value: string } }): void;
  onVerifyTap(): Promise<void>;
  onResetStudentTap(): void;
  onPasswordInput(event: { detail: { value: string } }): void;
  onConfirmInput(event: { detail: { value: string } }): void;
  onNicknameInput(event: { detail: { value: string } }): void;
  onAgreeToggle(): void;
  onSubmitTap(): Promise<void>;
  onGoLoginTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: Record<string, unknown>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const user = {
  id: '33333333-3333-4333-8333-333333333333',
  nickname: '同学4821',
  avatarKey: 'avatar_default',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
  studentIdMasked: '2023****03',
};

let definition: Omit<RegisterInstance, 'data' | 'setData'> & { data: RegisterData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let reLaunches: string[];

function createPage(): RegisterInstance {
  const page = Object.create(definition) as RegisterInstance;
  page.data = { ...definition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  requests = [];
  reLaunches = [];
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
    reLaunch: ({ url }: { url: string }) => reLaunches.push(url),
    navigateTo: vi.fn(),
  };
  await import('../miniprogram/pages/register/index');
});

describe('two-step student registration page', () => {
  it('verifies the student id, moves to step 2, and registers with auto-login', async () => {
    reply = (request) => {
      if (request.url.endsWith('/auth/student-verify')) {
        request.success({
          statusCode: 200,
          data: { data: { verified: true, ticket: 'ticket.sig', expiresAt: '2026-12-24T06:20:00.000Z', message: '已通过本校学号核验' } },
        });
      } else if (request.url.endsWith('/auth/register')) {
        request.success({
          statusCode: 201,
          data: { data: { token: 'new-token', user, nextStep: 'home' } },
        });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();
    page.onStudentIdInput({ detail: { value: ' 20230 003 ' } });
    await page.onVerifyTap();
    expect(requests[0].data).toEqual({ studentId: '20230003' });
    expect(page.data).toMatchObject({
      step: 2,
      verificationTicket: 'ticket.sig',
      verifiedStudentId: '20230003',
      verifying: false,
    });

    page.onPasswordInput({ detail: { value: 'XueShu2026' } });
    page.onConfirmInput({ detail: { value: 'XueShu2026' } });
    page.onNicknameInput({ detail: { value: '小书' } });
    page.onAgreeToggle();
    await page.onSubmitTap();

    expect(requests[1].url).toBe('http://127.0.0.1:3000/api/v1/auth/register');
    expect(requests[1].data).toMatchObject({
      verificationTicket: 'ticket.sig',
      password: 'XueShu2026',
      confirmPassword: 'XueShu2026',
      nickname: '小书',
      agreeTerms: true,
    });
    expect(storage.get('shuxiang.session.token')).toBe('new-token');
    expect(reLaunches).toEqual(['/pages/home/index']);
  });

  it('surfaces distinct verify errors and keeps the user on step 1', async () => {
    const cases = [
      { statusCode: 422, code: 'STUDENT_ID_NOT_MATCHED', message: '该学号暂未匹配到本校在册学生，请核对后重试', action: '' },
      { statusCode: 409, code: 'STUDENT_ID_REGISTERED', message: '该学号已注册，可直接登录或找回密码', action: 'login' },
      { statusCode: 503, code: 'VERIFY_SERVICE_UNAVAILABLE', message: '核验服务暂时不可用，请稍后再试', action: 'retry' },
    ];
    for (const item of cases) {
      reply = (request) =>
        request.success({
          statusCode: item.statusCode,
          data: { error: { code: item.code, message: item.message, requestId: 'r' } },
        });
      const page = createPage();
      page.onStudentIdInput({ detail: { value: '20230003' } });
      await page.onVerifyTap();
      expect(page.data).toMatchObject({
        step: 1,
        verifyMessage: item.message,
        verifyAction: item.action,
        verifying: false,
      });
    }
  });

  it('validates password, confirmation, nickname and terms before submitting', async () => {
    const page = createPage();
    page.setData({
      step: 2,
      verifiedStudentId: '2023A003',
      verificationTicket: 'ticket.sig',
      password: 'short',
      confirmPassword: 'short',
    });
    await page.onSubmitTap();
    expect(requests).toHaveLength(0);
    expect(page.data.passwordError).toBe('密码为 8–20 位字母与数字组合');

    page.onPasswordInput({ detail: { value: '2023A003' } });
    page.onConfirmInput({ detail: { value: '2023A003' } });
    await page.onSubmitTap();
    expect(page.data.passwordError).toBe('密码不能与学号相同');

    page.onPasswordInput({ detail: { value: 'XueShu2026' } });
    page.onConfirmInput({ detail: { value: 'XueShu2026' } });
    await page.onSubmitTap();
    expect(page.data.feedback).toBe('请先阅读并同意《用户协议》与《隐私政策》');
    expect(requests).toHaveLength(0);
  });
});
