import { guardVerifiedPage, LOGIN_ROUTE } from '../../state/session';

interface PlaceholderFeature {
  title: string;
  milestone: string;
  description: string;
  notes: string[];
}

// M4B governance/report/appeal/enforcement pages are now real routes. Unknown features stay a safe static fallback.
const FEATURES: Record<string, PlaceholderFeature> = {};

function resolveFeature(feature: string | undefined): PlaceholderFeature {
  return (
    FEATURES[feature ?? ''] ?? {
      title: '功能建设中',
      milestone: '后续开放',
      description: '该功能尚未开放，本页不会请求后端或展示伪造的数据。',
      notes: [],
    }
  );
}

type PlaceholderData = PlaceholderFeature;

interface PlaceholderMethods {
  onLoad(options: { feature?: string }): void;
  onShow(): Promise<void>;
  onGoHomeTap(): void;
}

Page<PlaceholderData, PlaceholderMethods>({
  data: {
    title: '功能建设中',
    milestone: '后续开放',
    description: '该功能尚未开放，本页不会请求后端或展示伪造的数据。',
    notes: [],
  },

  onLoad(options) {
    const resolved = resolveFeature(options.feature);
    this.setData({
      title: resolved.title,
      milestone: resolved.milestone,
      description: resolved.description,
      notes: resolved.notes,
    });
  },

  async onShow() {
    try {
      await guardVerifiedPage();
    } catch {
      wx.reLaunch({ url: LOGIN_ROUTE });
    }
  },

  onGoHomeTap() {
    wx.switchTab({ url: '/pages/home/index' });
  },
});
