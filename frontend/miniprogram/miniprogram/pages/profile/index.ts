import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  clearSessionState,
  currentSessionGuard,
  guardVerifiedPage,
  isSessionGuardCurrent,
  LOGIN_ROUTE,
  signOutAndGoLogin,
} from '../../state/session';
import { formatApiError } from '../../utils/errors';
import { getAvatarAsset, getVerificationLabel } from '../../utils/format';

interface ProfileView {
  nickname: string;
  avatar: string;
  verificationLabel: string;
  accountLabel: string;
  studentIdMasked: string;
  completedDeals: number;
}

interface ProfileData {
  userView: ProfileView | null;
  banned: boolean;
  loading: boolean;
  error: string;
  loggingOut: boolean;
  pendingReservationCount: number;
  onSaleCount: number;
}

interface ProfileMethods {
  onShow(): Promise<void>;
  onRetryTap(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  onLogoutTap(): Promise<void>;
  onMyListingsTap(): void;
  onReservationsTap(): void;
  onMyReportsTap(): void;
  onAppealsTap(): void;
  onProfileEditTap(): void;
  onChangePasswordTap(): void;
  onSafetyTap(): void;
  onPrivacyTap(): void;
  onDeleteAccountTap(): void;
}

const runtimes = new WeakMap<object, { generation: number }>();

function runtimeFor(page: object): { generation: number } {
  let runtime = runtimes.get(page);
  if (!runtime) {
    runtime = { generation: 0 };
    runtimes.set(page, runtime);
  }
  return runtime;
}

Page<ProfileData, ProfileMethods>({
  data: {
    userView: null,
    banned: false,
    loading: true,
    error: '',
    loggingOut: false,
    pendingReservationCount: 0,
    onSaleCount: 0,
  },

  async onShow() {
    const runtime = runtimeFor(this);
    runtime.generation += 1;
    const generation = runtime.generation;
    const startGuard = currentSessionGuard();
    this.setData({ loading: true, error: '', pendingReservationCount: 0, onSaleCount: 0 });
    try {
      const user = await guardVerifiedPage();
      if (!user || runtime.generation !== generation) {
        this.setData({ loading: false });
        return;
      }
      this.setData({
        loading: false,
        banned: user.status === 'BANNED',
        userView: {
          nickname: user.nickname,
          avatar: getAvatarAsset(user.avatarKey),
          verificationLabel: getVerificationLabel(user.campusVerificationStatus),
          accountLabel: user.status === 'ACTIVE' ? '正常' : '已封禁',
          studentIdMasked: user.studentIdMasked ?? '',
          completedDeals: user.completedDeals ?? 0,
        },
        onSaleCount: user.onSaleCount ?? 0,
      });
      const requestGuard = currentSessionGuard();
      try {
        const sellerPage = await api.listMyReservations('seller', undefined, 1);
        if (
          runtime.generation === generation &&
          isSessionGuardCurrent(requestGuard)
        ) {
          this.setData({ pendingReservationCount: sellerPage.pendingCount });
        }
      } catch (countError) {
        if (runtime.generation !== generation) {
          return;
        }
        if (countError instanceof ApiError && countError.status === 401) {
          if (countError.tokenInvalidated || isSessionGuardCurrent(requestGuard)) {
            clearSessionState(true);
            wx.reLaunch({ url: LOGIN_ROUTE });
          }
        }
        if (runtime.generation === generation) {
          this.setData({ pendingReservationCount: 0 });
        }
        // Pending-count failure is non-blocking; the reservation page still has full state.
      }
    } catch (error) {
      if (runtime.generation !== generation || !isSessionGuardCurrent(startGuard)) {
        return;
      }
      this.setData({
        loading: false,
        userView: null,
        error: formatApiError(error, '个人信息加载失败，请稍后重试'),
      });
    }
  },

  onHide() {
    runtimeFor(this).generation += 1;
  },

  onUnload() {
    runtimeFor(this).generation += 1;
  },

  async onRetryTap() {
    await this.onShow();
  },

  async onLogoutTap() {
    if (this.data.loggingOut) {
      return;
    }
    const confirmed = await confirmAction('退出登录', '退出后将清除本机登录态，需要重新输入学号和密码登录。', '退出');
    if (!confirmed) {
      return;
    }
    this.setData({ loggingOut: true });
    try {
      await signOutAndGoLogin();
      this.setData({ userView: null, pendingReservationCount: 0, onSaleCount: 0 });
    } finally {
      this.setData({ loggingOut: false });
    }
  },

  onMyListingsTap() {
    wx.navigateTo({ url: '/pages/my-listings/index' });
  },

  onReservationsTap() {
    wx.navigateTo({ url: '/pages/reservations/index' });
  },

  onAppealsTap() {
    wx.navigateTo({ url: '/pages/enforcement/index' });
  },

  onMyReportsTap() {
    wx.navigateTo({ url: '/pages/my-reports/index' });
  },

  onProfileEditTap() {
    wx.navigateTo({ url: '/pages/profile-edit/index' });
  },

  onChangePasswordTap() {
    wx.navigateTo({ url: '/pages/change-password/index' });
  },

  onSafetyTap() {
    wx.navigateTo({ url: '/pages/info/index?type=safety' });
  },

  onPrivacyTap() {
    wx.navigateTo({ url: '/pages/info/index?type=privacy' });
  },

  onDeleteAccountTap() {
    wx.navigateTo({ url: '/pages/info/index?type=delete' });
  },
});

function confirmAction(title: string, content: string, confirmText: string): Promise<boolean> {
  if (typeof wx.showModal !== 'function') {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    wx.showModal({
      title,
      content,
      confirmText,
      cancelText: '取消',
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}
