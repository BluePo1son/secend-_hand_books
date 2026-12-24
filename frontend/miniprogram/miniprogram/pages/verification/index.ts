import type { PublicUser } from '../../services/api-client';
import { ApiError } from '../../services/api-client';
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
  latestReason: string;
  latestSubmittedAt: string;
  loading: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
}

interface VerificationMethods {
  onShow(): Promise<void>;
  loadState(): Promise<void>;
  onRetryTap(): Promise<void>;
  onLogoutTap(): Promise<void>;
}

Page<VerificationData, VerificationMethods>({
  data: {
    user: null,
    statusLabel: '',
    latestReason: '',
    latestSubmittedAt: '',
    loading: true,
    feedback: '',
    feedbackKind: '',
  },

  async onShow() {
    await this.loadState();
  },

  async loadState() {
    if (!api.getToken()) {
      clearSessionState();
      wx.reLaunch({ url: LOGIN_ROUTE });
      return;
    }
    this.setData({ loading: true, feedback: '' });
    try {
      const user = await api.getMe();
      setSessionUser(user);
      if (user.campusVerificationStatus === 'VERIFIED') {
        wx.reLaunch({ url: postAuthUrlFor(user) });
        return;
      }
      let latestReason = '';
      let latestSubmittedAt = '';
      try {
        const status = await api.getVerificationStatus();
        latestReason = status.latest?.decisionReason ?? '';
        latestSubmittedAt = formatBeijingTime(status.latest?.submittedAt);
      } catch {
        // Progress details are supplementary; the account status from /me is authoritative.
      }
      this.setData({
        user,
        statusLabel: getVerificationLabel(user.campusVerificationStatus),
        latestReason,
        latestSubmittedAt,
        loading: false,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSessionState();
        wx.reLaunch({ url: LOGIN_ROUTE });
        return;
      }
      this.setData({
        loading: false,
        feedback: formatApiError(error, '核验状态加载失败，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },

  async onRetryTap() {
    await this.loadState();
  },

  async onLogoutTap() {
    await signOutAndGoLogin();
  },
});
