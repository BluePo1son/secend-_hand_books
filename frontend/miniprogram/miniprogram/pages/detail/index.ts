import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  buildDetailReturnTarget,
  clearAuthReturnTarget,
  rememberAuthReturnTarget,
} from '../../state/auth-return';
import {
  guardVerifiedPage,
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
  readOnly: boolean;
  statusNotice: string;
  loadToken: number;
}

interface DetailMethods {
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  loadDetail(): Promise<void>;
  onRetryTap(): Promise<void>;
  onManageEditTap(): void;
  onMyListingsTap(): void;
  onFutureActionTap(event: { currentTarget: { dataset: { feature?: string } } }): void;
  onBackHomeTap(): void;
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
    readOnly: false,
    statusNotice: '',
    loadToken: 0,
  },

  onLoad(options) {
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

  async loadDetail() {
    const id = this.data.listingId;
    if (!id) {
      this.setData({ loading: false, error: '缺少书目编号，无法查看详情', listing: null });
      return;
    }
    const loadToken = this.data.loadToken + 1;
    this.setData({ loadToken, loading: true, error: '' });
    try {
      const listing = await api.getListing(id);
      if (this.data.loadToken !== loadToken) {
        return;
      }
      const user = sessionState.user;
      const isOwner = Boolean(user && listing.seller.id === user.id);
      const active = user?.status === 'ACTIVE';
      const canEdit =
        isOwner && active && (listing.status === 'ON_SALE' || listing.status === 'DELISTED');
      const canManage = isOwner && active;
      const view = toListingDetailView(listing);
      this.setData({
        listing: view,
        loading: false,
        error: '',
        isOwner,
        canEdit,
        canManage,
        showFutureActions: !isOwner && active && listing.status === 'ON_SALE',
        readOnly: user?.status === 'BANNED',
        statusNotice: listing.status === 'ON_SALE' ? '' : `当前书目状态：${view.statusLabel}`,
      });
    } catch (error) {
      if (this.data.loadToken !== loadToken) {
        return;
      }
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
      this.setData({
        loading: false,
        listing: null,
        isOwner: false,
        canEdit: false,
        canManage: false,
        showFutureActions: false,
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

  onFutureActionTap(event) {
    const feature = event.currentTarget.dataset.feature;
    if (!feature) {
      return;
    }
    wx.navigateTo({ url: `/pages/placeholder/index?feature=${encodeURIComponent(feature)}` });
  },

  onBackHomeTap() {
    wx.switchTab({ url: '/pages/home/index' });
  },
});
