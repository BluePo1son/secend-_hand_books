import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import { postAuthUrlFor, setSessionUser } from '../../state/session';
import { formatApiError } from '../../utils/errors';

const STUDENT_ID_PATTERN = /^[A-Za-z0-9]{4,20}$/;
const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*[0-9]).{8,20}$/;

function normalizeStudentId(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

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
  feedbackKind: 'success' | 'error' | '';
}

interface RegisterMethods {
  onStudentIdInput(event: { detail: { value: string } }): void;
  onVerifyTap(): Promise<void>;
  onResetStudentTap(): void;
  onPasswordInput(event: { detail: { value: string } }): void;
  onConfirmInput(event: { detail: { value: string } }): void;
  onNicknameInput(event: { detail: { value: string } }): void;
  onTogglePassword(): void;
  onAgreeToggle(): void;
  onOpenAgreement(event: { currentTarget: { dataset: { type?: string } } }): void;
  onSubmitTap(): Promise<void>;
  onGoLoginTap(): void;
}

Page<RegisterData, RegisterMethods>({
  data: {
    step: 1,
    studentId: '',
    verifying: false,
    verifyMessage: '',
    studentIdError: '',
    verifyAction: '',
    verificationTicket: '',
    verifiedStudentId: '',
    password: '',
    confirmPassword: '',
    nickname: '',
    showPassword: false,
    agreeTerms: false,
    submitting: false,
    passwordError: '',
    confirmError: '',
    nicknameError: '',
    feedback: '',
    feedbackKind: '',
  },

  onStudentIdInput(event) {
    this.setData({ studentId: event.detail.value, studentIdError: '', verifyMessage: '', verifyAction: '' });
  },

  async onVerifyTap() {
    if (this.data.verifying) {
      return;
    }
    const normalized = normalizeStudentId(this.data.studentId);
    if (!STUDENT_ID_PATTERN.test(normalized)) {
      this.setData({ studentIdError: '请输入正确的学号', verifyAction: '', verifyMessage: '' });
      return;
    }
    this.setData({ verifying: true, studentIdError: '', verifyMessage: '', verifyAction: '' });
    try {
      const result = await api.verifyStudentId(normalized);
      this.setData({
        verifying: false,
        step: 2,
        verificationTicket: result.ticket,
        verifiedStudentId: normalized,
        verifyMessage: result.message,
        feedback: '',
        feedbackKind: '',
      });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 'STUDENT_ID_INVALID') {
          this.setData({ verifying: false, studentIdError: '请输入正确的学号' });
          return;
        }
        if (error.code === 'STUDENT_ID_NOT_MATCHED') {
          this.setData({
            verifying: false,
            verifyMessage: '该学号暂未匹配到本校在册学生，请核对后重试',
            verifyAction: '',
          });
          return;
        }
        if (error.code === 'STUDENT_ID_REGISTERED') {
          this.setData({
            verifying: false,
            verifyMessage: '该学号已注册，可直接登录或找回密码',
            verifyAction: 'login',
          });
          return;
        }
        if (error.code === 'VERIFY_SERVICE_UNAVAILABLE') {
          this.setData({
            verifying: false,
            verifyMessage: '核验服务暂时不可用，请稍后再试',
            verifyAction: 'retry',
          });
          return;
        }
      }
      this.setData({
        verifying: false,
        verifyMessage: formatApiError(error, '核验服务暂时不可用，请稍后再试'),
        verifyAction: 'retry',
      });
    }
  },

  onResetStudentTap() {
    this.setData({
      step: 1,
      verificationTicket: '',
      verifiedStudentId: '',
      password: '',
      confirmPassword: '',
      passwordError: '',
      confirmError: '',
      feedback: '',
      feedbackKind: '',
      verifyMessage: '',
      verifyAction: '',
    });
  },

  onPasswordInput(event) {
    this.setData({ password: event.detail.value, passwordError: '', feedback: '', feedbackKind: '' });
  },

  onConfirmInput(event) {
    this.setData({ confirmPassword: event.detail.value, confirmError: '', feedback: '', feedbackKind: '' });
  },

  onNicknameInput(event) {
    this.setData({ nickname: event.detail.value, nicknameError: '' });
  },

  onTogglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  onAgreeToggle() {
    this.setData({ agreeTerms: !this.data.agreeTerms, feedback: '', feedbackKind: '' });
  },

  onOpenAgreement(event) {
    const type = event.currentTarget.dataset.type;
    if (type === 'terms' || type === 'privacy') {
      wx.navigateTo({ url: `/pages/info/index?type=${type}` });
    }
  },

  async onSubmitTap() {
    if (this.data.submitting) {
      return;
    }
    const { password, confirmPassword, nickname, verifiedStudentId, verificationTicket } = this.data;
    const passwordError = !PASSWORD_PATTERN.test(password)
      ? '密码为 8–20 位字母与数字组合'
      : password.toUpperCase() === verifiedStudentId.toUpperCase()
        ? '密码不能与学号相同'
        : '';
    const confirmError = !confirmErrorMatches(password, confirmPassword) ? '两次输入的密码不一致' : '';
    const trimmedNickname = nickname.trim();
    const nicknameError =
      trimmedNickname && (Array.from(trimmedNickname).length < 2 || Array.from(trimmedNickname).length > 12)
        ? '昵称需为 2–12 个字'
        : '';
    if (passwordError || confirmError || nicknameError) {
      this.setData({ passwordError, confirmError, nicknameError, feedback: '', feedbackKind: '' });
      return;
    }
    if (!this.data.agreeTerms) {
      this.setData({
        feedback: '请先阅读并同意《用户协议》与《隐私政策》',
        feedbackKind: 'error',
      });
      return;
    }
    this.setData({ submitting: true, feedback: '', feedbackKind: '' });
    try {
      const result = await api.registerAccount({
        verificationTicket,
        password,
        confirmPassword,
        ...(trimmedNickname ? { nickname: trimmedNickname } : {}),
        agreeTerms: true,
      });
      setSessionUser(result.user);
      this.setData({ submitting: false });
      wx.reLaunch({ url: postAuthUrlFor(result.user) });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 'PASSWORD_INVALID') {
          this.setData({ submitting: false, passwordError: error.message });
          return;
        }
        if (error.code === 'PASSWORD_MISMATCH') {
          this.setData({ submitting: false, confirmError: '两次输入的密码不一致' });
          return;
        }
        if (error.code === 'NICKNAME_INVALID') {
          this.setData({ submitting: false, nicknameError: '昵称需为 2–12 个字' });
          return;
        }
        if (error.code === 'STUDENT_ID_REGISTERED') {
          this.setData({
            submitting: false,
            step: 1,
            verifyMessage: '该学号已注册，可直接登录或找回密码',
            verifyAction: 'login',
          });
          return;
        }
        if (error.code === 'VERIFY_TICKET_EXPIRED' || error.code === 'VERIFY_TICKET_INVALID') {
          this.setData({
            submitting: false,
            step: 1,
            verificationTicket: '',
            verifyMessage: '学号核验已失效，请重新核验',
            verifyAction: '',
          });
          return;
        }
      }
      this.setData({
        submitting: false,
        feedback: formatApiError(error, '注册没有完成，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },

  onGoLoginTap() {
    wx.reLaunch({ url: '/pages/index/index' });
  },
});

function confirmErrorMatches(password: string, confirmPassword: string): boolean {
  return Boolean(confirmPassword) && password === confirmPassword;
}
