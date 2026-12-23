import {
  DEMO_ACCOUNTS,
  DEMO_INVITE_CODE,
  ENABLE_DEMO_LOGIN,
} from '../../config';
import type { PublicUser } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  clearSessionState,
  postAuthUrlFor,
  restoreSession,
  setSessionUser,
  signOutAndGoLogin,
} from '../../state/session';
import { formatApiError } from '../../utils/errors';
import { getVerificationLabel } from '../../utils/format';

interface IndexData {
  user: PublicUser | null;
  verificationLabel: string;
  loading: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  showDemo: boolean;
  demoAccounts: readonly { code: string; label: string; hint: string }[];
  demoInviteCode: string;
}

interface IndexMethods {
  onLoad(): Promise<void>;
  onRetryRestoreTap(): Promise<void>;
  onLoginTap(): Promise<void>;
  onDemoLoginTap(event: { currentTarget: { dataset: { code?: string } } }): Promise<void>;
  onLogoutTap(): Promise<void>;
  performLogin(code: string): Promise<void>;
}

Page<IndexData, IndexMethods>({
  data: {
    user: null,
    verificationLabel: '',
    loading: false,
    feedback: '',
    feedbackKind: '',
    showDemo: ENABLE_DEMO_LOGIN,
    demoAccounts: ENABLE_DEMO_LOGIN ? DEMO_ACCOUNTS : [],
    demoInviteCode: ENABLE_DEMO_LOGIN ? DEMO_INVITE_CODE : '',
  },

  async onLoad() {
    if (!api.getToken()) {
      clearSessionState(true);
      return;
    }
    this.setData({ loading: true, feedback: '', feedbackKind: '' });
    try {
      const user = await restoreSession();
      if (!user) {
        return;
      }
      this.setData({
        user,
        verificationLabel: getVerificationLabel(user.campusVerificationStatus),
        feedback: '已恢复本机会话，正在进入书巷…',
        feedbackKind: 'success',
      });
      wx.reLaunch({ url: postAuthUrlFor(user) });
    } catch (error) {
      this.setData({
        user: null,
        feedback: formatApiError(error, '登录状态恢复失败，请重新登录'),
        feedbackKind: 'error',
      });
    } finally {
      this.setData({ loading: false });
    }
  },

  async onRetryRestoreTap() {
    await this.onLoad();
  },

  async onLoginTap() {
    // Development-only fake login retained from M1. Real wx.login is an M5 integration.
    const code = `dev-miniprogram-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    await this.performLogin(code);
  },

  async onDemoLoginTap(event) {
    const code = event.currentTarget.dataset.code;
    if (!ENABLE_DEMO_LOGIN || !DEMO_ACCOUNTS.some((account) => account.code === code)) {
      this.setData({ feedback: '演示账号仅在本地开发环境可用', feedbackKind: 'error' });
      return;
    }
    await this.performLogin(code as string);
  },

  async onLogoutTap() {
    if (this.data.loading) {
      return;
    }
    this.setData({ loading: true });
    try {
      await signOutAndGoLogin();
      this.setData({
        user: null,
        verificationLabel: '',
        feedback: '已退出登录，本机会话令牌已清除。',
        feedbackKind: 'success',
      });
    } catch (error) {
      this.setData({
        user: null,
        verificationLabel: '',
        feedback: formatApiError(error, '退出登录失败，本地令牌已清除'),
        feedbackKind: 'error',
      });
    } finally {
      this.setData({ loading: false });
    }
  },

  async performLogin(code: string) {
    if (this.data.loading) {
      return;
    }
    this.setData({ loading: true, feedback: '', feedbackKind: '' });
    try {
      const result = await api.loginWithWechatCode(code);
      setSessionUser(result.user);
      this.setData({
        user: result.user,
        verificationLabel: getVerificationLabel(result.user.campusVerificationStatus),
        feedback: '开发环境模拟登录成功，正在进入书巷…',
        feedbackKind: 'success',
      });
      wx.reLaunch({ url: postAuthUrlFor(result.user) });
    } catch (error) {
      this.setData({
        feedback: formatApiError(error, '登录失败，请稍后重试'),
        feedbackKind: 'error',
      });
    } finally {
      this.setData({ loading: false });
    }
  },
});
