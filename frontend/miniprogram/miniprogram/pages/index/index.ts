import { ApiError } from '../../services/api-client';
import type { PublicUser } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  clearSessionState,
  postAuthUrlFor,
  restoreSession,
  setSessionUser,
} from '../../state/session';
import { formatApiError } from '../../utils/errors';

const STUDENT_ID_PATTERN = /^[A-Za-z0-9]{4,20}$/;

function normalizeStudentId(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

interface IndexData {
  user: PublicUser | null;
  studentId: string;
  password: string;
  showPassword: boolean;
  loading: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  studentIdError: string;
  passwordError: string;
}

interface IndexMethods {
  onLoad(): Promise<void>;
  onRetryRestoreTap(): Promise<void>;
  onStudentIdInput(event: { detail: { value: string } }): void;
  onPasswordInput(event: { detail: { value: string } }): void;
  onTogglePassword(): void;
  onLoginTap(): Promise<void>;
  onRegisterTap(): void;
  onForgotPasswordTap(): void;
  performLogin(): Promise<void>;
}

Page<IndexData, IndexMethods>({
  data: {
    user: null,
    studentId: '',
    password: '',
    showPassword: false,
    loading: false,
    feedback: '',
    feedbackKind: '',
    studentIdError: '',
    passwordError: '',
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
      this.setData({ user });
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

  onStudentIdInput(event) {
    this.setData({ studentId: event.detail.value, studentIdError: '', feedback: '' });
  },

  onPasswordInput(event) {
    this.setData({ password: event.detail.value, passwordError: '', feedback: '' });
  },

  onTogglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  async onLoginTap() {
    await this.performLogin();
  },

  onRegisterTap() {
    wx.navigateTo({ url: '/pages/register/index' });
  },

  onForgotPasswordTap() {
    wx.navigateTo({ url: '/pages/forgot-password/index' });
  },

  async performLogin() {
    if (this.data.loading) {
      return;
    }
    const normalized = normalizeStudentId(this.data.studentId);
    const studentIdError = !STUDENT_ID_PATTERN.test(normalized) ? '请输入正确的学号' : '';
    const passwordError = !this.data.password ? '请输入密码' : '';
    if (studentIdError || passwordError) {
      this.setData({ studentIdError, passwordError, feedback: '', feedbackKind: '' });
      return;
    }
    this.setData({ loading: true, feedback: '', feedbackKind: '', studentIdError: '', passwordError: '' });
    try {
      const result = await api.loginWithPassword(normalized, this.data.password);
      setSessionUser(result.user);
      this.setData({ user: result.user, password: '' });
      wx.reLaunch({ url: postAuthUrlFor(result.user) });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 'STUDENT_ID_INVALID') {
          this.setData({ studentIdError: '请输入正确的学号', loading: false });
          return;
        }
        if (error.code === 'AUTH_INVALID_CREDENTIALS') {
          this.setData({ feedback: '学号或密码不正确', feedbackKind: 'error', loading: false });
          return;
        }
        if (error.code === 'AUTH_ACCOUNT_LOCKED') {
          this.setData({ feedback: error.message, feedbackKind: 'error', loading: false });
          return;
        }
      }
      this.setData({
        feedback: formatApiError(error, '登录失败，请稍后重试'),
        feedbackKind: 'error',
        loading: false,
      });
    }
  },
});
