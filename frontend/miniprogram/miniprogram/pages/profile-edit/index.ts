import { api } from '../../services/runtime';
import { chooseListingImagePaths, uploadAvatar } from '../../services/upload';
import { guardVerifiedPage, setSessionUser } from '../../state/session';
import { formatApiError } from '../../utils/errors';
import {
  getAvatarAsset,
  isPresetAvatarKey,
  isUploadedAvatarKey,
} from '../../utils/format';

const AVATAR_CHOICES = [
  { key: 'avatar_default', label: '素纸', asset: '/assets/avatars/avatar_default.png' },
  { key: 'avatar_leaf', label: '松叶', asset: '/assets/avatars/avatar_leaf.png' },
  { key: 'avatar_sun', label: '暖阳', asset: '/assets/avatars/avatar_sun.png' },
];

interface ProfileEditData {
  nickname: string;
  /** 当前已保存的头像 key（预设 key 或 /uploads/avatars/...）。 */
  avatarKey: string;
  /** 当前预览地址（本地预设资源或后端静态地址）。 */
  avatarPreview: string;
  /** 选中的预设头像 key；使用自定义头像时为空字符串。 */
  presetKey: string;
  usingCustomAvatar: boolean;
  avatarChoices: typeof AVATAR_CHOICES;
  uploading: boolean;
  saving: boolean;
  nicknameError: string;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
}

interface ProfileEditMethods {
  onNicknameInput(event: { detail: { value: string } }): void;
  onAvatarTap(event: { currentTarget: { dataset: { key?: string } } }): void;
  onChooseAvatarTap(): Promise<void>;
  onSaveTap(): Promise<void>;
}

function resolvePresetKey(avatarKey: string): string {
  if (isUploadedAvatarKey(avatarKey)) {
    return '';
  }
  return isPresetAvatarKey(avatarKey) ? avatarKey : 'avatar_default';
}

Page<ProfileEditData, ProfileEditMethods>({
  data: {
    nickname: '',
    avatarKey: 'avatar_default',
    avatarPreview: getAvatarAsset('avatar_default'),
    presetKey: 'avatar_default',
    usingCustomAvatar: false,
    avatarChoices: AVATAR_CHOICES,
    uploading: false,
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
      const custom = isUploadedAvatarKey(user.avatarKey);
      const presetKey = resolvePresetKey(user.avatarKey);
      this.setData({
        nickname: user.nickname,
        avatarKey: user.avatarKey,
        avatarPreview: getAvatarAsset(custom ? user.avatarKey : presetKey),
        presetKey,
        usingCustomAvatar: custom,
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
      this.setData({
        presetKey: key,
        usingCustomAvatar: false,
        avatarPreview: getAvatarAsset(key),
        feedback: '',
        feedbackKind: '',
      });
    }
  },

  async onChooseAvatarTap() {
    if (this.data.uploading || this.data.saving) {
      return;
    }
    const paths = await chooseListingImagePaths(1);
    const filePath = paths[0];
    if (!filePath) {
      return;
    }
    this.setData({ uploading: true, feedback: '', feedbackKind: '', nicknameError: '' });
    try {
      const user = await uploadAvatar(filePath);
      setSessionUser(user);
      this.setData({
        uploading: false,
        avatarKey: user.avatarKey,
        avatarPreview: getAvatarAsset(user.avatarKey),
        presetKey: '',
        usingCustomAvatar: true,
        feedback: '头像已更新',
        feedbackKind: 'success',
      });
    } catch (error) {
      this.setData({
        uploading: false,
        feedback: formatApiError(error, '头像上传失败，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },

  async onSaveTap() {
    if (this.data.saving) {
      return;
    }
    if (this.data.uploading) {
      this.setData({ feedback: '头像正在上传，请稍候再保存', feedbackKind: 'error' });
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
      const payload: { nickname: string; avatarKey?: string } = { nickname };
      // 自定义头像在上传时已生效；仅当选择预设头像时才随资料保存覆盖 avatarKey。
      if (!this.data.usingCustomAvatar && this.data.presetKey) {
        payload.avatarKey = this.data.presetKey;
      }
      const user = await api.updateMe(payload);
      setSessionUser(user);
      const custom = isUploadedAvatarKey(user.avatarKey);
      const presetKey = resolvePresetKey(user.avatarKey);
      this.setData({
        saving: false,
        nickname: user.nickname,
        avatarKey: user.avatarKey,
        avatarPreview: getAvatarAsset(custom ? user.avatarKey : presetKey),
        presetKey,
        usingCustomAvatar: custom,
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
