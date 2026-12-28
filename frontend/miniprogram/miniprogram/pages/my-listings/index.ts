import type { Listing } from '../../services/api';
import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  guardVerifiedPage,
  LOGIN_ROUTE,
  sessionState,
  VERIFICATION_ROUTE,
} from '../../state/session';
import { markBrowseDirty } from '../../state/ui';
import { formatApiError } from '../../utils/errors';
import {
  getStatusLabel,
  toListingCardView,
  type ListingCardView,
} from '../../utils/format';

const PAGE_SIZE = 20;

interface MyListingItem extends ListingCardView {
  status: string;
  statusLabel: string;
  statusTone: 'sale' | 'delisted' | 'closed';
  canEdit: boolean;
  canDelist: boolean;
  canRelist: boolean;
}

interface MyListingsData {
  items: MyListingItem[];
  loading: boolean;
  loadingMore: boolean;
  error: string;
  loadMoreError: string;
  nextCursor: string | null;
  hasMore: boolean;
  initialized: boolean;
  empty: boolean;
  readOnly: boolean;
  actionId: string | null;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  loadToken: number;
}

interface MyListingsMethods {
  onShow(): Promise<void>;
  loadPage(reset?: boolean): Promise<void>;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onLoadMoreRetryTap(): Promise<void>;
  loadMore(): Promise<void>;
  onPullDownRefresh(): Promise<void>;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onListingCoverError(event: { currentTarget: { dataset: { id?: string } } }): void;
  onEnforcementTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onEditTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onDelistTap(event: { currentTarget: { dataset: { id?: string } } }): Promise<void>;
  onRelistTap(event: { currentTarget: { dataset: { id?: string } } }): Promise<void>;
  performDelist(id: string): Promise<void>;
  performRelist(id: string): Promise<void>;
  handleActionError(error: unknown, fallback: string): Promise<void>;
  onGoPublishTap(): void;
}

function toMyListingItem(listing: Listing, canWrite: boolean): MyListingItem {
  const card = toListingCardView(listing);
  const editable = canWrite && (listing.status === 'ON_SALE' || listing.status === 'DELISTED');
  return {
    ...card,
    status: listing.status,
    statusLabel: getStatusLabel(listing.status),
    statusTone:
      listing.status === 'ON_SALE'
        ? 'sale'
        : listing.status === 'DELISTED' || listing.status === 'FORCE_DELISTED'
          ? 'delisted'
          : 'closed',
    canEdit: editable,
    canDelist: canWrite && listing.status === 'ON_SALE',
    canRelist: canWrite && listing.status === 'DELISTED',
  };
}

Page<MyListingsData, MyListingsMethods>({
  data: {
    items: [],
    loading: true,
    loadingMore: false,
    error: '',
    loadMoreError: '',
    nextCursor: null,
    hasMore: false,
    initialized: false,
    empty: false,
    readOnly: false,
    actionId: null,
    feedback: '',
    feedbackKind: '',
    loadToken: 0,
  },

  async onShow() {
    try {
      const user = await guardVerifiedPage();
      if (!user) {
        return;
      }
      this.setData({ readOnly: user.status === 'BANNED', feedback: '', feedbackKind: '' });
      await this.loadPage(true);
    } catch (error) {
      this.setData({
        loading: false,
        initialized: true,
        empty: false,
        error: formatApiError(error, '我的发布加载失败，请稍后重试'),
      });
    }
  },

  async loadPage(reset = true) {
    const requestToken = reset ? this.data.loadToken + 1 : this.data.loadToken;
    if (reset) {
      this.setData({
        loadToken: requestToken,
        items: [],
        loading: true,
        loadingMore: false,
        error: '',
        loadMoreError: '',
        nextCursor: null,
        hasMore: false,
        initialized: false,
        empty: false,
      });
    } else {
      this.setData({ loading: true, error: '' });
    }
    try {
      const page = await api.listMyListings(undefined, PAGE_SIZE);
      if (this.data.loadToken !== requestToken) {
        return;
      }
      const canWrite = sessionState.user?.status === 'ACTIVE';
      const items = page.items.map((listing) => toMyListingItem(listing, canWrite));
      this.setData({
        items,
        nextCursor: page.nextCursor,
        hasMore: Boolean(page.nextCursor),
        loading: false,
        initialized: true,
        empty: items.length === 0,
        error: '',
        loadMoreError: '',
      });
    } catch (error) {
      if (this.data.loadToken !== requestToken) {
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
        items: [],
        loading: false,
        initialized: true,
        empty: false,
        nextCursor: null,
        hasMore: false,
        error: formatApiError(error, '我的发布加载失败，请稍后重试'),
      });
    }
  },

  async onRetryTap() {
    this.setData({ feedback: '', feedbackKind: '' });
    await this.loadPage(true);
  },

  async onReachBottom() {
    await this.loadMore();
  },

  async onLoadMoreRetryTap() {
    this.setData({ loadMoreError: '' });
    await this.loadMore();
  },

  async loadMore() {
    const { loading, loadingMore, hasMore, nextCursor, loadMoreError, loadToken } = this.data;
    if (loading || loadingMore || !hasMore || !nextCursor || loadMoreError) {
      return;
    }
    this.setData({ loadingMore: true, loadMoreError: '' });
    try {
      const page = await api.listMyListings(nextCursor, PAGE_SIZE);
      if (this.data.loadToken !== loadToken) {
        return;
      }
      const canWrite = sessionState.user?.status === 'ACTIVE';
      const seen = new Set(this.data.items.map((item) => item.id));
      const appended: MyListingItem[] = [];
      for (const listing of page.items) {
        if (!seen.has(listing.id)) {
          seen.add(listing.id);
          appended.push(toMyListingItem(listing, canWrite));
        }
      }
      this.setData({
        items: [...this.data.items, ...appended],
        nextCursor: page.nextCursor,
        hasMore: Boolean(page.nextCursor),
        loadingMore: false,
        loadMoreError: '',
      });
    } catch (error) {
      if (this.data.loadToken !== loadToken) {
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        wx.reLaunch({ url: LOGIN_ROUTE });
        return;
      }
      this.setData({
        loadingMore: false,
        loadMoreError: formatApiError(error, '下一页加载失败，请重试'),
      });
    }
  },

  async onPullDownRefresh() {
    try {
      if (this.data.initialized) {
        this.setData({ feedback: '', feedbackKind: '' });
        await this.loadPage(true);
      } else {
        await this.onShow();
      }
    } finally {
      if (typeof wx.stopPullDownRefresh === 'function') {
        wx.stopPullDownRefresh();
      }
    }
  },

  onCardTap(event) {
    const id = event.currentTarget.dataset.id;
    if (id) {
      wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(id)}` });
    }
  },

  onListingCoverError(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) {
      return;
    }
    let changed = false;
    const items = this.data.items.map((item) => {
      if (item.id !== id || !item.coverImage) {
        return item;
      }
      changed = true;
      return { ...item, coverImage: '' };
    });
    if (changed) {
      this.setData({ items });
    }
  },

  onEditTap(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || !this.data.items.some((item) => item.id === id && item.canEdit)) {
      return;
    }
    wx.navigateTo({ url: `/pages/listing-edit/index?id=${encodeURIComponent(id)}` });
  },

  onEnforcementTap(event) {
    const id = event.currentTarget.dataset.id;
    if (id) {
      wx.navigateTo({
        url: `/pages/enforcement/index?listingId=${encodeURIComponent(id)}`,
      });
    }
  },

  async onDelistTap(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || this.data.actionId || this.data.readOnly) {
      return;
    }
    const item = this.data.items.find((entry) => entry.id === id);
    if (!item?.canDelist) {
      return;
    }
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: '下架书目',
        content: '下架后其他同学将看不到这本书，可稍后重新上架。',
        confirmText: '确认下架',
        cancelText: '暂不下架',
        success: (result) => resolve(Boolean(result.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) {
      return;
    }
    await this.performDelist(id);
  },

  async performDelist(id) {
    if (this.data.actionId) {
      return;
    }
    this.setData({ actionId: id, feedback: '', feedbackKind: '' });
    try {
      const updated = await api.delistListing(id);
      markBrowseDirty();
      this.setData({
        items: this.data.items.map((item) =>
          item.id === id ? toMyListingItem(updated, true) : item,
        ),
        feedback: '已下架，其他同学将不再看到这本书，可稍后重新上架。',
        feedbackKind: 'success',
      });
    } catch (error) {
      await this.handleActionError(error, '下架失败，请稍后重试');
    } finally {
      if (this.data.actionId === id) {
        this.setData({ actionId: null });
      }
    }
  },

  async onRelistTap(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || this.data.actionId || this.data.readOnly) {
      return;
    }
    const item = this.data.items.find((entry) => entry.id === id);
    if (!item?.canRelist) {
      return;
    }
    await this.performRelist(id);
  },

  async performRelist(id) {
    if (this.data.actionId) {
      return;
    }
    this.setData({ actionId: id, feedback: '', feedbackKind: '' });
    try {
      const updated = await api.relistListing(id);
      markBrowseDirty();
      this.setData({
        items: this.data.items.map((item) =>
          item.id === id ? toMyListingItem(updated, true) : item,
        ),
        feedback: '已重新上架，沿用原书目与首次发布时间。',
        feedbackKind: 'success',
      });
    } catch (error) {
      await this.handleActionError(error, '重新上架失败，请稍后重试');
    } finally {
      if (this.data.actionId === id) {
        this.setData({ actionId: null });
      }
    }
  },

  async handleActionError(error: unknown, fallback: string): Promise<void> {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        wx.reLaunch({ url: LOGIN_ROUTE });
        return;
      }
      if (error.code === 'VERIFICATION_REQUIRED') {
        wx.redirectTo({ url: VERIFICATION_ROUTE });
        return;
      }
      if (
        error.code === 'INVALID_STATE_TRANSITION' ||
        error.code === 'LISTING_NOT_EDITABLE' ||
        error.code === 'LISTING_NOT_FOUND' ||
        error.code === 'ACCOUNT_BANNED'
      ) {
        const message = formatApiError(error, '书目状态已更新，请刷新后重试');
        await this.loadPage(true);
        this.setData({
          feedback: message,
          feedbackKind: 'error',
          ...(error.code === 'ACCOUNT_BANNED' ? { readOnly: true } : {}),
        });
        return;
      }
    }
    this.setData({ feedback: formatApiError(error, fallback), feedbackKind: 'error' });
  },

  onGoPublishTap() {
    wx.switchTab({ url: '/pages/publish/index' });
  },
});
