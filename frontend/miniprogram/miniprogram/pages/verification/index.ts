import { DEMO_INVITE_CODE, ENABLE_DEMO_LOGIN } from '../../config';
import type { CampusVerificationStatus, PublicUser } from '../../services/api-client';
import { ApiError } from '../../services/api-client';
import type {
  VerificationMethod,
  VerificationStatusResult,
  VerificationSubmitResult,
} from '../../services/api';
import { api } from '../../services/runtime';
import {
  clearSessionState,
  LOGIN_ROUTE,
  postAuthUrlFor,
  setSessionUser,
  signOutAndGoLogin,
} from '../../state/session';
import { formatApiError } from '../../utils/errors';
import { formatBeijingTime, getVerificationLabel } from '../../utils/format';

interface VerificationData {
  user: PublicUser | null;
  statusLabel: string;
  driver: string;
  latestMethodLabel: string;
  latestStatusLabel: string;
  latestReason: string;
  latestSubmittedAt: string;
  latestReviewedAt: string;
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
  refreshing: boolean;
  writeConfirmed: boolean;
  showDemo: boolean;
  demoInviteCode: string;
}

interface VerificationMethods {
  onShow(): Promise<void>;
  loadState(): Promise<void>;
  onRetryTap(): Promise<void>;
  onRefreshStatusTap(): Promise<void>;
  fetchCurrentUserAfterWrite(): Promise<PublicUser | null>;
  applyConfirmedWrite(status: CampusVerificationStatus, method?: VerificationMethod): void;
  onLogoutTap(): Promise<void>;
  onInviteInput(event: { detail: { value: string } }): void;
  onStatementInput(event: { detail: { value: string } }): void;
  onRedeemTap(): Promise<void>;
  onSubmitVerificationTap(): Promise<void>;
}

const METHOD_LABELS: Record<VerificationMethod, string> = {
  INVITE: '邀请码认证',
  MANUAL: '文字说明认证',
  FAKE: '开发环境模拟认证',
};

function applyVerification(
  user: PublicUser,
  verification: VerificationStatusResult,
): Partial<VerificationData> {
  const status = user.campusVerificationStatus;
  const latest = verification.latest;
  const banned = user.status === 'BANNED';
  const canTry = !banned && (status === 'UNVERIFIED' || status === 'REJECTED');
  const driver = verification.driver;
  return {
    user,
    statusLabel: getVerificationLabel(status),
    driver,
    latestMethodLabel: latest ? METHOD_LABELS[latest.method] ?? latest.method : '',
    latestStatusLabel: latest ? getVerificationLabel(latest.status) : '',
    latestReason: latest?.decisionReason ?? '',
    latestSubmittedAt: formatBeijingTime(latest?.submittedAt),
    latestReviewedAt: formatBeijingTime(latest?.reviewedAt),
    banned,
    canRedeem: canTry && driver === 'invite',
    isManual: canTry && driver === 'manual',
    isFake: canTry && driver === 'fake',
    loading: false,
  };
}

Page<VerificationData, VerificationMethods>({
  data: {
    user: null,
    statusLabel: '',
    driver: '',
    latestMethodLabel: '',
    latestStatusLabel: '',
    latestReason: '',
    latestSubmittedAt: '',
    latestReviewedAt: '',
    loading: true,
    redeeming: false,
    submitting: false,
    inviteCode: '',
    statement: '',
    statementLength: 0,
    feedback: '',
    feedbackKind: '',
    canRedeem: false,
    isManual: false,
    isFake: false,
    banned: false,
    syncError: '',
    refreshing: false,
    writeConfirmed: false,
    showDemo: ENABLE_DEMO_LOGIN,
    demoInviteCode: ENABLE_DEMO_LOGIN ? DEMO_INVITE_CODE : '',
  },

  async onShow() {
    if (this.data.writeConfirmed && this.data.syncError) {
      return;
    }
    await this.loadState();
  },

  async loadState() {
    if (!api.getToken()) {
      clearSessionState();
      wx.reLaunch({ url: LOGIN_ROUTE });
      return;
    }
    this.setData({ loading: true });
    try {
      const [user, verification] = await Promise.all([
        api.getMe(),
        api.getVerificationStatus(),
      ]);
      setSessionUser(user);
      if (user.campusVerificationStatus === 'VERIFIED') {
        wx.reLaunch({ url: postAuthUrlFor(user) });
        return;
      }
      this.setData({
        ...applyVerification(user, verification),
        syncError: '',
        writeConfirmed: false,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSessionState();
        wx.reLaunch({ url: LOGIN_ROUTE });
        return;
      }
      this.setData({
        loading: false,
        feedback: formatApiError(error, '认证状态加载失败，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },

  async onRetryTap() {
    this.setData({ feedback: '', feedbackKind: '' });
    await this.loadState();
  },

  async onLogoutTap() {
    if (this.data.redeeming || this.data.submitting) {
      return;
    }
    await signOutAndGoLogin();
  },

  applyConfirmedWrite(status, method) {
    this.setData({
      writeConfirmed: true,
      statusLabel: getVerificationLabel(status),
      canRedeem: false,
      isManual: false,
      isFake: false,
      latestStatusLabel: getVerificationLabel(status),
      latestReason: '',
      ...(method ? { latestMethodLabel: METHOD_LABELS[method] ?? method } : {}),
    });
  },

  async fetchCurrentUserAfterWrite() {
    this.setData({ refreshing: true });
    try {
      const user = await api.getMe();
      setSessionUser(user);
      this.setData({ user, refreshing: false, syncError: '', loading: false });
      return user;
    } catch (error) {
      this.setData({
        refreshing: false,
        syncError: formatApiError(
          error,
          '认证结果已保存，但刷新登录状态失败，请点击“重试刷新登录状态”',
        ),
      });
      return null;
    }
  },

  async onRefreshStatusTap() {
    if (this.data.refreshing || this.data.redeeming || this.data.submitting) {
      return;
    }
    const user = await this.fetchCurrentUserAfterWrite();
    if (!user) {
      return;
    }
    const statusLabel = getVerificationLabel(user.campusVerificationStatus);
    this.setData({ statusLabel });
    if (user.campusVerificationStatus === 'VERIFIED') {
      this.setData({
        canRedeem: false,
        isManual: false,
        isFake: false,
        feedback: '认证成功，正在进入书巷…',
        feedbackKind: 'success',
      });
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '认证成功', icon: 'success' });
      }
      wx.reLaunch({ url: postAuthUrlFor(user) });
      return;
    }
    this.setData({
      feedback: `登录状态已刷新，当前认证状态：${statusLabel}`,
      feedbackKind: 'success',
    });
  },

  onInviteInput(event) {
    this.setData({ inviteCode: event.detail.value, feedback: '', feedbackKind: '' });
  },

  onStatementInput(event) {
    const statement = event.detail.value;
    this.setData({
      statement,
      statementLength: statement.trim().length,
      feedback: '',
      feedbackKind: '',
    });
  },

  async onRedeemTap() {
    if (this.data.redeeming) {
      return;
    }
    if (!this.data.canRedeem) {
      this.setData({ feedback: '当前状态不可兑换邀请码，请刷新认证状态', feedbackKind: 'error' });
      return;
    }
    const code = this.data.inviteCode.trim();
    if (!code) {
      this.setData({ feedback: '请输入邀请码', feedbackKind: 'error' });
      return;
    }
    this.setData({ redeeming: true, feedback: '', feedbackKind: '' });
    try {
      await api.redeemInviteCode(code);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSessionState();
        wx.reLaunch({ url: LOGIN_ROUTE });
        return;
      }
      this.setData({
        redeeming: false,
        feedback: formatApiError(error, '邀请码兑换失败，请稍后重试'),
        feedbackKind: 'error',
      });
      return;
    }

    this.applyConfirmedWrite('VERIFIED');
    const user = await this.fetchCurrentUserAfterWrite();
    if (user && user.campusVerificationStatus === 'VERIFIED') {
      this.setData({
        redeeming: false,
        statusLabel: '已认证',
        feedback: '认证成功，正在进入书巷…',
        feedbackKind: 'success',
      });
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '认证成功', icon: 'success' });
      }
      wx.reLaunch({ url: postAuthUrlFor(user) });
    } else if (!user) {
      const localUser = this.data.user
        ? { ...this.data.user, campusVerificationStatus: 'VERIFIED' as const }
        : null;
      if (localUser) {
        setSessionUser(localUser);
      }
      this.setData({
        redeeming: false,
        user: localUser,
        feedback:
          '邀请码兑换成功，认证已经生效；但刷新登录状态失败，请点击“重试刷新登录状态”。',
        feedbackKind: 'success',
      });
    } else {
      this.setData({
        redeeming: false,
        statusLabel: getVerificationLabel(user.campusVerificationStatus),
        feedback:
          '邀请码兑换请求已成功，但服务端认证状态尚未刷新为已认证，请点击“重试刷新登录状态”。',
        feedbackKind: 'success',
      });
    }
  },

  async onSubmitVerificationTap() {
    if (this.data.submitting) {
      return;
    }
    const manual = this.data.isManual;
    const fake = this.data.isFake;
    if (!manual && !fake) {
      this.setData({ feedback: '当前认证方式暂不可用，请刷新认证状态', feedbackKind: 'error' });
      return;
    }
    const statement = this.data.statement.trim();
    if (manual && (statement.length < 5 || statement.length > 500)) {
      this.setData({ feedback: '请填写 5–500 字本人说明', feedbackKind: 'error' });
      return;
    }
    if (fake && statement.length > 0 && (statement.length < 5 || statement.length > 500)) {
      this.setData({
        feedback: '认证说明需为 5–500 字，或留空使用开发环境模拟认证',
        feedbackKind: 'error',
      });
      return;
    }
    this.setData({ submitting: true, feedback: '', feedbackKind: '' });
    let result: VerificationSubmitResult;
    try {
      result = await api.submitVerification(manual ? statement : statement || undefined);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSessionState();
        wx.reLaunch({ url: LOGIN_ROUTE });
        return;
      }
      this.setData({
        submitting: false,
        feedback: formatApiError(error, '提交认证失败，请稍后重试'),
        feedbackKind: 'error',
      });
      return;
    }

    this.applyConfirmedWrite(result.status, result.method);
    const user = await this.fetchCurrentUserAfterWrite();
    if (user && user.campusVerificationStatus === 'VERIFIED') {
      this.setData({
        submitting: false,
        statusLabel: '已认证',
        feedback: '认证成功，正在进入书巷…',
        feedbackKind: 'success',
      });
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '认证成功', icon: 'success' });
      }
      wx.reLaunch({ url: postAuthUrlFor(user) });
    } else if (!user) {
      const localUser = this.data.user
        ? { ...this.data.user, campusVerificationStatus: result.status }
        : null;
      if (localUser) {
        setSessionUser(localUser);
      }
      this.setData({
        submitting: false,
        user: localUser,
        feedback:
          result.status === 'PENDING'
            ? '认证申请已提交成功，但刷新登录状态失败，请点击“重试刷新登录状态”。'
            : '认证请求已成功，但刷新登录状态失败，请点击“重试刷新登录状态”。',
        feedbackKind: 'success',
      });
    } else {
      const actualStatus = user.campusVerificationStatus;
      this.setData({
        submitting: false,
        statusLabel: getVerificationLabel(actualStatus),
        feedback:
          actualStatus === 'PENDING'
            ? '认证申请已提交，请等待运营审核'
            : '认证请求已成功，请点击“重试刷新登录状态”查看最新状态',
        feedbackKind: 'success',
      });
    }
  },
});
