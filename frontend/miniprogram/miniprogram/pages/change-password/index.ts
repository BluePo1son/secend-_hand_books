import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import { guardVerifiedPage } from '../../state/session';
import { formatApiError } from '../../utils/errors';

const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*[0-9]).{8,20}$/;

interface ChangePasswordData {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  showPassword: boolean;
  submitting: boolean;
  currentError: string;
  passwordError: string;
  confirmError: string;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
}

interface ChangePasswordMethods {
  onCurrentInput(event: { detail: { value: string } }): void;
  onNewInput(event: { detail: { value: string } }): void;
  onConfirmInput(event: { detail: { value: string } }): void;
  onTogglePassword(): void;
  onSubmitTap(): Promise<void>;
}

Page<ChangePasswordData, ChangePasswordMethods>({
  data: {
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    showPassword: false,
    submitting: false,
    currentError: '',
    passwordError: '',
    confirmError: '',
    feedback: '',
    feedbackKind: '',
  },

  async onShow() {
    try {
      await guardVerifiedPage();
    } catch (error) {
      this.setData({ feedback: formatApiError(error, '无法确认登录状态'), feedbackKind: 'error' });
    }
  },

  onCurrentInput(event) {
    this.setData({ currentPassword: event.detail.value, currentError: '', feedback: '' });
  },

  onNewInput(event) {
    this.setData({ newPassword: event.detail.value, passwordError: '', feedback: '' });
  },

  onConfirmInput(event) {
    this.setData({ confirmPassword: event.detail.value, confirmError: '', feedback: '' });
  },

  onTogglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  async onSubmitTap() {
    if (this.data.submitting) {
      return;
    }
    const { currentPassword, newPassword, confirmPassword } = this.data;
    const currentError = currentPassword ? '' : '请输入当前密码';
    const passwordError = !PASSWORD_PATTERN.test(newPassword)
      ? '密码为 8–20 位字母与数字组合'
      : '';
    const confirmError = confirmPassword !== newPassword ? '两次输入的密码不一致' : '';
    if (currentError || passwordError || confirmError) {
      this.setData({ currentError, passwordError, confirmError, feedback: '' });
      return;
    }
    this.setData({
      submitting: true,
      currentError: '',
      passwordError: '',
      confirmError: '',
      feedback: '',
      feedbackKind: '',
    });
    try {
      await api.changePassword({ currentPassword, newPassword, confirmPassword });
      this.setData({
        submitting: false,
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
        feedback: '密码已修改，其他设备上的登录已退出',
        feedbackKind: 'success',
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CURRENT_PASSWORD_INCORRECT') {
        this.setData({ submitting: false, currentError: '当前密码不正确' });
        return;
      }
      if (error instanceof ApiError && error.code === 'PASSWORD_INVALID') {
        this.setData({ submitting: false, passwordError: error.message });
        return;
      }
      this.setData({
        submitting: false,
        feedback: formatApiError(error, '密码修改没有成功，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },
});
