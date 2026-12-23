import { beforeEach, describe, expect, it, vi } from 'vitest';

interface VerificationPageData {
  user: { nickname: string; campusVerificationStatus: string; status: string } | null;
  statusLabel: string;
  driver: string;
  latestStatusLabel: string;
  latestReason: string;
  latestSubmittedAt: string;
  loading: boolean;
  redeeming: boolean;
  submitting: boolean;
  inviteCode: string;
  statement: string;
  statementLength: number;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  canRedeem: boolean;
  isManual: boolean;
  isFake: boolean;
  banned: boolean;
  syncError: string;
  writeConfirmed: boolean;
  refreshing: boolean;
  showDemo: boolean;
  demoInviteCode: string;
}

interface VerificationPageInstance {
  data: VerificationPageData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onInviteInput(event: { detail: { value: string } }): void;
  onStatementInput(event: { detail: { value: string } }): void;
  onRedeemTap(): Promise<void>;
  onSubmitVerificationTap(): Promise<void>;
  onRetryTap(): Promise<void>;
  onRefreshStatusTap(): Promise<void>;
  onLogoutTap(): Promise<void>;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: { code?: string; statement?: string };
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
const verified = { ...unverified, nickname: '新同学', campusVerificationStatus: 'VERIFIED' };

let pageDefinition: Omit<VerificationPageInstance, 'data' | 'setData'> & {
  data: VerificationPageData;
};
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let reLaunches: string[];
let redirects: string[];

function createPage(): VerificationPageInstance {
  const page = Object.create(pageDefinition) as VerificationPageInstance;
  page.data = { ...pageDefinition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'candidate-token');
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
    showToast: vi.fn(),
  };
  await import('../miniprogram/pages/verification/index');
});

describe('verification gate and invite redemption page', () => {
  it('loads /me and /verification/status and exposes invite redemption for an unverified account', async () => {
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: unverified } });
      } else if (request.url.endsWith('/verification/status')) {
        request.success({
          statusCode: 200,
          data: { data: { status: 'UNVERIFIED', driver: 'invite', latest: null } },
        });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();

    await page.onShow();

    expect(requests.map((request) => request.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/me',
      'http://127.0.0.1:3000/api/v1/verification/status',
    ]);
    expect(requests.every((request) => request.header.Authorization === 'Bearer candidate-token')).toBe(true);
    expect(page.data).toMatchObject({
      user: unverified,
      statusLabel: '未认证',
      driver: 'invite',
      loading: false,
      canRedeem: true,
      isManual: false,
      isFake: false,
    });
  });

  it('redeems a trimmed invite code, refreshes /me, and enters home', async () => {
    reply = (request) => {
      if (request.url.endsWith('/invite-codes/redeem')) {
        expect(request.method).toBe('POST');
        expect(request.data).toEqual({ code: 'SHUXIANG-DEMO-2026' });
        request.success({ statusCode: 200, data: { data: { status: 'VERIFIED', method: 'INVITE' } } });
      } else if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: verified } });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();
    page.setData({ canRedeem: true });
    page.onInviteInput({ detail: { value: '  SHUXIANG-DEMO-2026  ' } });

    await page.onRedeemTap();

    expect(requests[0]).toMatchObject({
      url: 'http://127.0.0.1:3000/api/v1/verification/invite-codes/redeem',
      method: 'POST',
      data: { code: 'SHUXIANG-DEMO-2026' },
    });
    expect(page.data).toMatchObject({ user: verified, redeeming: false, feedbackKind: 'success' });
    expect(reLaunches).toEqual(['/pages/home/index']);
  });

  it('maps invite errors without clearing the input or navigating away', async () => {
    reply = (request) =>
      request.success({
        statusCode: 400,
        data: {
          error: { code: 'INVITE_CODE_INVALID', message: '邀请码无效', requestId: 'req-invite' },
        },
      });
    const page = createPage();
    page.setData({ canRedeem: true });
    page.onInviteInput({ detail: { value: 'WRONG-CODE' } });

    await page.onRedeemTap();

    expect(page.data).toMatchObject({
      inviteCode: 'WRONG-CODE',
      redeeming: false,
      feedbackKind: 'error',
    });
    expect(page.data.feedback).toContain('邀请码无效');
    expect(page.data.feedback).toContain('req-invite');
    expect(reLaunches).toEqual([]);
  });

  it('blocks invite redemption while a review is pending and shows the latest state', async () => {
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({
          statusCode: 200,
          data: { data: { ...unverified, campusVerificationStatus: 'PENDING' } },
        });
      } else {
        request.success({
          statusCode: 200,
          data: {
            data: {
              status: 'PENDING',
              driver: 'invite',
              latest: {
                id: 'v-1',
                method: 'MANUAL',
                status: 'PENDING',
                decisionReason: null,
                submittedAt: '2026-12-22T05:00:00.000Z',
                reviewedAt: null,
              },
            },
          },
        });
      }
    };
    const page = createPage();

    await page.onShow();

    expect(page.data).toMatchObject({
      statusLabel: '审核中',
      canRedeem: false,
      latestStatusLabel: '审核中',
      latestSubmittedAt: '2026-12-22 13:00',
    });
  });

  it('supports documented fake-driver text verification and refreshes /me', async () => {
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        const submitted = requests.some((item) =>
          item.url.endsWith('/verification/submissions'),
        );
        request.success({ statusCode: 200, data: { data: submitted ? verified : unverified } });
      } else if (request.url.endsWith('/verification/status')) {
        request.success({
          statusCode: 200,
          data: { data: { status: 'UNVERIFIED', driver: 'fake', latest: null } },
        });
      } else if (request.url.endsWith('/verification/submissions')) {
        request.success({
          statusCode: 200,
          data: { data: { status: 'VERIFIED', method: 'FAKE', verificationId: 'v-2' } },
        });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.isFake).toBe(true);

    await page.onSubmitVerificationTap();

    const submit = requests.find((request) => request.url.endsWith('/verification/submissions'));
    expect(submit).toMatchObject({ method: 'POST', data: {} });
    expect(reLaunches).toEqual(['/pages/home/index']);
    expect(page.data.user?.campusVerificationStatus).toBe('VERIFIED');
  });

  it('validates manual statement length locally before submitting', async () => {
    reply = () => {
      throw new Error('Should not call backend for an invalid statement');
    };
    const page = createPage();
    page.setData({ isManual: true, statement: '  短   ', statementLength: 5 });

    await page.onSubmitVerificationTap();

    expect(requests).toHaveLength(0);
    expect(page.data.feedbackKind).toBe('error');
    expect(page.data.feedback).toContain('5–500');
  });

  it('treats invite redemption and the following /me refresh as separate results and retries only the refresh', async () => {
    let refreshAttempt = 0;
    reply = (request) => {
      if (request.url.endsWith('/invite-codes/redeem')) {
        request.success({
          statusCode: 200,
          data: { data: { status: 'VERIFIED', method: 'INVITE' } },
        });
      } else if (request.url.endsWith('/me')) {
        refreshAttempt += 1;
        if (refreshAttempt === 1) {
          request.fail({ errMsg: 'request:fail timeout' });
        } else {
          request.success({ statusCode: 200, data: { data: verified } });
        }
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();
    page.setData({
      canRedeem: true,
      user: unverified,
      inviteCode: 'SHUXIANG-DEMO-2026',
    });

    await page.onRedeemTap();

    expect(requests.map((request) => request.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/verification/invite-codes/redeem',
      'http://127.0.0.1:3000/api/v1/me',
    ]);
    expect(page.data).toMatchObject({
      redeeming: false,
      feedbackKind: 'success',
      writeConfirmed: true,
      canRedeem: false,
      statusLabel: '已认证',
    });
    expect(page.data.feedback).toContain('兑换成功');
    expect(page.data.syncError).toContain('无法连接后端服务');
    expect(reLaunches).toEqual([]);

    await page.onRefreshStatusTap();

    expect(requests.filter((request) => request.url.endsWith('/invite-codes/redeem'))).toHaveLength(1);
    expect(requests.filter((request) => request.url.endsWith('/me'))).toHaveLength(2);
    expect(page.data).toMatchObject({
      user: verified,
      syncError: '',
      refreshing: false,
      feedbackKind: 'success',
    });
    expect(reLaunches).toEqual(['/pages/home/index']);
  });

  it('keeps a successful manual submission successful when /me refresh fails and allows refreshing again', async () => {
    let refreshAttempt = 0;
    reply = (request) => {
      if (request.url.endsWith('/verification/submissions')) {
        request.success({
          statusCode: 200,
          data: { data: { status: 'PENDING', method: 'MANUAL', verificationId: 'v-pending' } },
        });
      } else if (request.url.endsWith('/me')) {
        refreshAttempt += 1;
        if (refreshAttempt === 1) {
          request.fail({ errMsg: 'request:fail timeout' });
        } else {
          request.success({
            statusCode: 200,
            data: { data: { ...unverified, campusVerificationStatus: 'PENDING' } },
          });
        }
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();
    page.setData({
      isManual: true,
      user: unverified,
      statement: '本校在读学生，申请完成校内认证。',
      statementLength: 17,
    });

    await page.onSubmitVerificationTap();

    expect(page.data).toMatchObject({
      submitting: false,
      feedbackKind: 'success',
      writeConfirmed: true,
      statusLabel: '审核中',
      canRedeem: false,
      isManual: false,
    });
    expect(page.data.feedback).toContain('已提交');
    expect(page.data.syncError).toContain('无法连接后端服务');
    expect(reLaunches).toEqual([]);

    await page.onRefreshStatusTap();

    expect(page.data).toMatchObject({
      syncError: '',
      statusLabel: '审核中',
      refreshing: false,
      feedbackKind: 'success',
    });
    expect(page.data.user?.campusVerificationStatus).toBe('PENDING');
    expect(requests.filter((request) => request.url.endsWith('/verification/submissions'))).toHaveLength(1);
    expect(reLaunches).toEqual([]);
  });

  it('returns to a remembered detail target after invite redemption and consumes it', async () => {
    const { AUTH_RETURN_TARGET_KEY, rememberAuthReturnTarget } = await import(
      '../miniprogram/state/auth-return'
    );
    const target = '/pages/detail/index?id=detail-target-1';
    rememberAuthReturnTarget(target);
    reply = (request) => {
      if (request.url.endsWith('/invite-codes/redeem')) {
        request.success({
          statusCode: 200,
          data: { data: { status: 'VERIFIED', method: 'INVITE' } },
        });
      } else if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: verified } });
      } else {
        throw new Error(`Unexpected ${request.url}`);
      }
    };
    const page = createPage();
    page.setData({
      canRedeem: true,
      user: unverified,
      inviteCode: 'SHUXIANG-DEMO-2026',
    });

    await page.onRedeemTap();

    expect(reLaunches).toEqual([target]);
    expect(storage.has(AUTH_RETURN_TARGET_KEY)).toBe(false);
  });
});
