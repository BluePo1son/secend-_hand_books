import { guardVerifiedPage, signOutAndGoLogin } from '../../state/session';
import { formatApiError } from '../../utils/errors';
import { getAvatarAsset, getVerificationLabel } from '../../utils/format';

interface ProfileView {
  nickname: string;
  avatar: string;
  verificationLabel: string;
  accountLabel: string;
}

interface ProfileData {
  userView: ProfileView | null;
  banned: boolean;
  loading: boolean;
  error: string;
  loggingOut: boolean;
}

interface ProfileMethods {
  onShow(): Promise<void>;
  onRetryTap(): Promise<void>;
  onLogoutTap(): Promise<void>;
  onMyListingsTap(): void;
  onReservationsTap(): void;
  onAppealsTap(): void;
}

Page<ProfileData, ProfileMethods>({
  data: {
    userView: null,
    banned: false,
    loading: true,
    error: '',
    loggingOut: false,
  },

  async onShow() {
    this.setData({ loading: true, error: '' });
    try {
      const user = await guardVerifiedPage();
      if (!user) {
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
        },
      });
    } catch (error) {
      this.setData({
        loading: false,
        userView: null,
        error: formatApiError(error, '个人信息加载失败，请稍后重试'),
      });
    }
  },

  async onRetryTap() {
    await this.onShow();
  },

  async onLogoutTap() {
    if (this.data.loggingOut) {
      return;
    }
    this.setData({ loggingOut: true });
    try {
      await signOutAndGoLogin();
      this.setData({ userView: null });
    } finally {
      this.setData({ loggingOut: false });
    }
  },

  onMyListingsTap() {
    wx.navigateTo({ url: '/pages/my-listings/index' });
  },

  onReservationsTap() {
    wx.navigateTo({ url: '/pages/placeholder/index?feature=reservations' });
  },

  onAppealsTap() {
    wx.navigateTo({ url: '/pages/placeholder/index?feature=appeals' });
  },
});
