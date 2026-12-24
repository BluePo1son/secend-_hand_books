import { api } from '../../services/runtime';
import { guardVerifiedPage, setSessionUser } from '../../state/session';
import { formatApiError } from '../../utils/errors';
import { getAvatarAsset } from '../../utils/format';

const AVATAR_CHOICES = [
  { key: 'avatar_default', label: '素纸', asset: '/assets/avatars/avatar_default.png' },
  { key: 'avatar_leaf', label: '松叶', asset: '/assets/avatars/avatar_leaf.png' },
  { key: 'avatar_sun', label: '暖阳', asset: '/assets/avatars/avatar_sun.png' },
];

interface ProfileEditData {
  nickname: string;
  avatarKey: string;
  avatarChoices: typeof AVATAR_CHOICES;
  saving: boolean;
  nicknameError: string;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
}

interface ProfileEditMethods {
  onNicknameInput(event: { detail: { value: string } }): void;
  onAvatarTap(event: { currentTarget: { dataset: { key?: string } } }): void;
  onSaveTap(): Promise<void>;
}

Page<ProfileEditData, ProfileEditMethods>({
  data: {
    nickname: '',
    avatarKey: 'avatar_default',
    avatarChoices: AVATAR_CHOICES,
    saving: false,
    nicknameError: '',
    feedback: '',
    feedbackKind: '',
  },

  async onShow() {
    try {
      const user = await guardVerifiedPage();
      if (!user) {
        return;
      }
      this.setData({
        nickname: user.nickname,
        avatarKey: getAvatarAsset(user.avatarKey) === '/assets/avatars/avatar_leaf.png'
          ? 'avatar_leaf'
          : getAvatarAsset(user.avatarKey) === '/assets/avatars/avatar_sun.png'
            ? 'avatar_sun'
            : 'avatar_default',
      });
    } catch (error) {
      this.setData({
        feedback: formatApiError(error, '个人资料加载失败，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },

  onNicknameInput(event) {
    this.setData({ nickname: event.detail.value, nicknameError: '', feedback: '' });
  },

  onAvatarTap(event) {
    const key = event.currentTarget.dataset.key;
    if (key && AVATAR_CHOICES.some((choice) => choice.key === key)) {
      this.setData({ avatarKey: key, feedback: '' });
    }
  },

  async onSaveTap() {
    if (this.data.saving) {
      return;
    }
    const nickname = this.data.nickname.trim();
    const length = Array.from(nickname).length;
    if (length < 2 || length > 12) {
      this.setData({ nicknameError: '昵称需为 2–12 个字' });
      return;
    }
    this.setData({ saving: true, nicknameError: '', feedback: '', feedbackKind: '' });
    try {
      const user = await api.updateMe({ nickname, avatarKey: this.data.avatarKey });
      setSessionUser(user);
      this.setData({
        saving: false,
        feedback: '个人资料已保存',
        feedbackKind: 'success',
      });
    } catch (error) {
      this.setData({
        saving: false,
        feedback: formatApiError(error, '保存没有成功，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },
});
