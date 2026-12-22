import { API_BASE_URL } from '../../config';
import {
  ApiError,
  PublicUser,
  createApiClient,
  createWxStorage,
  createWxTransport,
} from '../../services/api-client';

const api = createApiClient({
  baseUrl: API_BASE_URL,
  storage: createWxStorage(),
  transport: createWxTransport(),
});

const verificationText: Record<PublicUser['campusVerificationStatus'], string> = {
  UNVERIFIED: '未认证（后续里程碑开放）',
  PENDING: '认证审核中',
  VERIFIED: '已认证',
  REJECTED: '认证未通过',
};

interface IndexData {
  user: PublicUser | null;
  verificationLabel: string;
  loading: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
}

interface IndexMethods {
  onLoginTap(): Promise<void>;
  onLogoutTap(): Promise<void>;
}

Page<IndexData, IndexMethods>({
  data: {
    user: null,
    verificationLabel: '',
    loading: false,
    feedback: '',
    feedbackKind: '',
  },

  async onLoad() {
    if (!api.getToken()) {
      return;
    }
    this.setData({ loading: true });
    try {
      const user = await api.getMe();
      this.setData({
        user,
        verificationLabel: verificationText[user.campusVerificationStatus],
      });
    } catch (error) {
      this.setData({
        user: null,
        feedback: error instanceof ApiError ? error.message : '登录状态恢复失败',
        feedbackKind: 'error',
      });
    } finally {
      this.setData({ loading: false });
    }
  },

  async onLoginTap() {
    if (this.data.loading) {
      return;
    }
    this.setData({ loading: true, feedback: '', feedbackKind: '' });
    try {
      // M1 backend uses the fake WeChat adapter; real wx.login is wired in M2.
      const code = `dev-miniprogram-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      const result = await api.loginWithWechatCode(code);
      this.setData({
        user: result.user,
        verificationLabel: verificationText[result.user.campusVerificationStatus],
        feedback: '开发环境模拟登录成功，token 已保存到本机存储。',
        feedbackKind: 'success',
      });
    } catch (error) {
      this.setData({
        feedback: error instanceof ApiError ? `${error.message}（${error.code}）` : '登录失败',
        feedbackKind: 'error',
      });
    } finally {
      this.setData({ loading: false });
    }
  },

  async onLogoutTap() {
    if (this.data.loading) {
      return;
    }
    this.setData({ loading: true });
    try {
      await api.logout();
      this.setData({
        user: null,
        verificationLabel: '',
        feedback: '已退出模拟登录，本机会话令牌已清除。',
        feedbackKind: 'success',
      });
    } catch (error) {
      this.setData({
        user: null,
        feedback: error instanceof ApiError ? error.message : '退出登录失败，本地令牌已清除',
        feedbackKind: 'error',
      });
    } finally {
      this.setData({ loading: false });
    }
  },
});
