import { guardVerifiedPage, LOGIN_ROUTE } from '../../state/session';

interface MessagesData {
  heading: string;
  notice: string;
}

interface MessagesMethods {
  onShow(): Promise<void>;
  onGoHomeTap(): void;
}

Page<MessagesData, MessagesMethods>({
  data: {
    heading: '消息',
    notice: '留言与会话将在 M3 接入，本页是静态占位，不会请求会话数据或伪造未读消息。',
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
