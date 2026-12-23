import { guardVerifiedPage, LOGIN_ROUTE } from '../../state/session';

interface PlaceholderFeature {
  title: string;
  milestone: string;
  description: string;
  notes: string[];
}

const FEATURES: Record<string, PlaceholderFeature> = {
  report: {
    title: '举报与反馈',
    milestone: '举报与处置 · M4 后续开放',
    description:
      '举报提交、运营核实与违规处置将在 M4 接入。当前不会提交举报或展示虚假的处理进度。',
    notes: ['虚假信息、违禁内容、诈骗或骚扰可反馈', '处置记录与通知随 M4 完善'],
  },
  reports: {
    title: '举报与反馈',
    milestone: '举报与处置 · M4 后续开放',
    description:
      '举报提交、运营核实与违规处置将在 M4 接入。当前不会提交举报或展示虚假的处理进度。',
    notes: ['虚假信息、违禁内容、诈骗或骚扰可反馈', '处置记录与通知随 M4 完善'],
  },
  appeals: {
    title: '违规处置与申诉',
    milestone: '处置记录、申诉与复核 · M4 后续开放',
    description:
      '平台强制下架、永久移除、处置原因与申诉结果将在 M4 接入。当前不提供申诉入口或假数据。',
    notes: ['处置须说明原因、依据与时间', '申诉不自动恢复展示', '仅运营可撤销处置'],
  },
  enforcement: {
    title: '违规处置记录',
    milestone: '平台处置 · M4 后续开放',
    description: '强制下架、永久移除、账号封禁与处置记录将在 M4 完善。当前仅可只读浏览书目。',
    notes: ['处置记录保留在卖家「我的发布」', '严重违规书目不提供公开详情', '运营处置须留痕'],
  },
};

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
