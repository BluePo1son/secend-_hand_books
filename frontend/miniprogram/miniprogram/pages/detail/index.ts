import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  buildDetailReturnTarget,
  clearAuthReturnTarget,
  rememberAuthReturnTarget,
} from '../../state/auth-return';
import { rememberConversation } from '../../state/conversation-cache';
import {
  clearSessionState,
  currentSessionGuard,
  guardVerifiedPage,
  isSessionGuardCurrent,
  LOGIN_ROUTE,
  sessionState,
  VERIFICATION_ROUTE,
} from '../../state/session';
import { formatApiError } from '../../utils/errors';
import {
  toListingDetailView,
  type ListingDetailView,
} from '../../utils/format';

interface DetailData {
  listingId: string;
  loading: boolean;
  error: string;
  listing: ListingDetailView | null;
  isOwner: boolean;
  canEdit: boolean;
  canManage: boolean;
  showFutureActions: boolean;
  canBook: boolean;
  bookingNotice: string;
  readOnly: boolean;
  statusNotice: string;
  loadToken: number;
  openingChat: boolean;
  actionFeedback: string;
}

interface DetailMethods {
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  onUnload(): void;
  onGalleryImageError(event: { currentTarget: { dataset: { index?: number | string } } }): void;
  loadDetail(): Promise<void>;
  onRetryTap(): Promise<void>;
  onManageEditTap(): void;
  onMyListingsTap(): void;
  onMessageTap(): Promise<void>;
  onBookingTap(): void;
  onReportListingTap(): void;
  onReportSellerTap(): void;
  onReportTap(): void;
  onBackHomeTap(): void;
  onPreviewImage(event: { currentTarget: { dataset: { src?: string } } }): void;
}

interface DetailRuntime {
  alive: boolean;
  openToken: number;
}

const detailRuntimes = new WeakMap<object, DetailRuntime>();

function runtimeFor(page: object): DetailRuntime {
  let runtime = detailRuntimes.get(page);
  if (!runtime) {
    runtime = { alive: true, openToken: 0 };
    detailRuntimes.set(page, runtime);
  }
  return runtime;
}

Page<DetailData, DetailMethods>({
  data: {
    listingId: '',
    loading: true,
    error: '',
    listing: null,
    isOwner: false,
    canEdit: false,
    canManage: false,
    showFutureActions: false,
    canBook: false,
    bookingNotice: '',
    readOnly: false,
    statusNotice: '',
    loadToken: 0,
    openingChat: false,
    actionFeedback: '',
  },

  onLoad(options) {
    const runtime = runtimeFor(this);
    runtime.alive = true;
    runtime.openToken = 0;
    const listingId = options.id ?? '';
    this.setData({ listingId });
    if (listingId) {
      rememberAuthReturnTarget(buildDetailReturnTarget(listingId));
    }
  },

  async onShow() {
    try {
      const user = await guardVerifiedPage();
      if (!user) {
        return;
      }
      clearAuthReturnTarget();
      await this.loadDetail();
    } catch (error) {
      this.setData({
        loading: false,
        listing: null,
        error: formatApiError(error, '书目详情加载失败，请稍后重试'),
      });
    }
  },

  onUnload() {
    const runtime = runtimeFor(this);
    runtime.alive = false;
    runtime.openToken += 1;
  },

  onGalleryImageError(event) {
    const listing = this.data.listing;
    const index = Number(event.currentTarget.dataset.index);
    if (
      !listing ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= listing.images.length
    ) {
      return;
    }
    const images = listing.images.filter((_, currentIndex) => currentIndex !== index);
    this.setData({ listing: { ...listing, images } });
  },

  async loadDetail() {
    const runtime = runtimeFor(this);
    const requestGuard = currentSessionGuard();
    const id = this.data.listingId;
    if (!id) {
      this.setData({ loading: false, error: '缺少书目编号，无法查看详情', listing: null });
      return;
    }
    const loadToken = this.data.loadToken + 1;
    this.setData({ loadToken, loading: true, error: '' });
    try {
      const listing = await api.getListing(id);
      if (
        !runtime.alive ||
        this.data.loadToken !== loadToken ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const user = sessionState.user;
      const isOwner = Boolean(user && listing.seller.id === user.id);
      const active = user?.status === 'ACTIVE';
      const canEdit =
        isOwner && active && (listing.status === 'ON_SALE' || listing.status === 'DELISTED');
      const canManage = isOwner && active;
      const view = toListingDetailView(listing);
      let bookingNotice = '';
      if (user?.status === 'BANNED') {
        bookingNotice = '账号已被封禁，无法预约交易。';
      } else if (isOwner) {
        bookingNotice = '这是你发布的书目，不能预约自己的书。';
      } else if (listing.status === 'RESERVATION_PENDING') {
        bookingNotice = '当前书目为预约中，已有待确认预约，暂不可再次预约。';
      } else if (listing.status === 'RESERVED') {
        bookingNotice = '当前书目为已预约（待交易），暂不可再次预约。';
      } else if (listing.status !== 'ON_SALE') {
        bookingNotice = `当前书目为「${view.statusLabel}」，暂不可预约。`;
      }
      const canBook = !isOwner && active && listing.status === 'ON_SALE';
      this.setData({
        listing: view,
        loading: false,
        error: '',
        isOwner,
        canEdit,
        canManage,
        showFutureActions: canBook,
        canBook,
        bookingNotice,
        readOnly: user?.status === 'BANNED',
        statusNotice: listing.status === 'ON_SALE' ? '' : `当前书目状态：${view.statusLabel}`,
      });
    } catch (error) {
      if (!runtime.alive || this.data.loadToken !== loadToken) {
        return;
      }
      if (error instanceof ApiError) {
        if (error.status === 401) {
          if (!error.tokenInvalidated && !isSessionGuardCurrent(requestGuard)) {
            return;
          }
          clearSessionState(true);
          wx.reLaunch({ url: LOGIN_ROUTE });
          return;
        }
        if (error.code === 'VERIFICATION_REQUIRED') {
          if (!isSessionGuardCurrent(requestGuard)) {
            return;
          }
          clearSessionState(true);
          wx.redirectTo({ url: VERIFICATION_ROUTE });
          return;
        }
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      this.setData({
        loading: false,
        listing: null,
        isOwner: false,
        canEdit: false,
        canManage: false,
        showFutureActions: false,
        canBook: false,
        bookingNotice: '',
        error: formatApiError(error, '书目详情加载失败，请稍后重试'),
      });
    }
  },

  async onRetryTap() {
    await this.onShow();
  },

  onManageEditTap() {
    if (!this.data.canEdit || !this.data.listingId) {
      return;
    }
    wx.navigateTo({
      url: `/pages/listing-edit/index?id=${encodeURIComponent(this.data.listingId)}`,
    });
  },

  onMyListingsTap() {
    wx.navigateTo({ url: '/pages/my-listings/index' });
  },

  async onMessageTap() {
    if (this.data.openingChat) {
      return;
    }
    if (!this.data.showFutureActions || !this.data.listingId) {
      const message = this.data.readOnly
        ? '账号已被封禁，不能发送留言'
        : this.data.canEdit
          ? '不能咨询自己发布的书目'
          : '当前书目不可留言';
      this.setData({ actionFeedback: message });
      return;
    }
    const runtime = runtimeFor(this);
    const initiatingUserId = sessionState.user?.id;
    if (!initiatingUserId) {
      wx.reLaunch({ url: LOGIN_ROUTE });
      return;
    }
    const openToken = runtime.openToken + 1;
    runtime.openToken = openToken;
    this.setData({ openingChat: true, actionFeedback: '' });
    try {
      const conversation = await api.openConversation(this.data.listingId);
      if (
        !runtime.alive ||
        runtime.openToken !== openToken ||
        sessionState.user?.id !== initiatingUserId
      ) {
        return;
      }
      rememberConversation(initiatingUserId, conversation);
      this.setData({ openingChat: false });
      wx.navigateTo({ url: `/pages/chat/index?id=${encodeURIComponent(conversation.id)}` });
    } catch (error) {
      if (
        !runtime.alive ||
        runtime.openToken !== openToken ||
        sessionState.user?.id !== initiatingUserId
      ) {
        return;
      }
      this.setData({ openingChat: false });
      if (error instanceof ApiError) {
        if (error.status === 401) {
          wx.reLaunch({ url: LOGIN_ROUTE });
          return;
        }
        if (error.code === 'VERIFICATION_REQUIRED') {
          wx.redirectTo({ url: VERIFICATION_ROUTE });
          return;
        }
      }
      const message = formatApiError(error, '打开留言失败，请稍后重试');
      this.setData({ actionFeedback: message });
      if (
        error instanceof ApiError &&
        (error.code === 'LISTING_NOT_AVAILABLE' ||
          error.code === 'LISTING_NOT_FOUND' ||
          error.code === 'CANNOT_CONTACT_OWN_LISTING')
      ) {
        await this.loadDetail();
        if (
          !runtime.alive ||
          runtime.openToken !== openToken ||
          sessionState.user?.id !== initiatingUserId
        ) {
          return;
        }
        this.setData({ actionFeedback: message });
      }
    }
  },

  onBookingTap() {
    if (!this.data.canBook || !this.data.listingId) {
      this.setData({
        actionFeedback: this.data.bookingNotice || '当前书目或账号暂不可预约交易。',
      });
      return;
    }
    wx.navigateTo({ url: `/pages/booking/index?id=${encodeURIComponent(this.data.listingId)}` });
  },

  onReportTap() {
    if (this.data.readOnly || this.data.isOwner) {
      return;
    }
    if (typeof wx.showActionSheet !== 'function') {
      this.onReportListingTap();
      return;
    }
    wx.showActionSheet({
      itemList: ['举报该书', '举报卖家'],
      success: (result) => {
        if (result.tapIndex === 0) {
          this.onReportListingTap();
        } else if (result.tapIndex === 1) {
          this.onReportSellerTap();
        }
      },
    });
  },

  onReportListingTap() {
    if (!this.data.listingId || this.data.readOnly) {
      return;
    }
    wx.navigateTo({
      url: `/pages/report/index?targetType=LISTING&targetId=${encodeURIComponent(this.data.listingId)}`,
    });
  },

  onReportSellerTap() {
    if (this.data.readOnly || this.data.isOwner) {
      return;
    }
    const sellerId = this.data.listing?.sellerId;
    if (!sellerId) {
      return;
    }
    wx.navigateTo({
      url: `/pages/report/index?targetType=USER&targetId=${encodeURIComponent(sellerId)}`,
    });
  },

  onPreviewImage(event) {
    const src = event.currentTarget.dataset.src;
    const urls = this.data.listing?.images ?? [];
    if (!src || urls.length === 0 || typeof wx.previewImage !== 'function') {
      return;
    }
    wx.previewImage({ current: src, urls });
  },

  onBackHomeTap() {
    wx.switchTab({ url: '/pages/home/index' });
  },
});
