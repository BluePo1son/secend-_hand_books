import { ApiError } from '../../services/api-client';
import {
  LISTING_CATEGORIES,
  type ListingCategory,
} from '../../services/api';
import { api } from '../../services/runtime';
import {
  guardVerifiedPage,
  LOGIN_ROUTE,
  VERIFICATION_ROUTE,
} from '../../state/session';
import {
  browseState,
  clearBrowseDirty,
  setPublishPreset,
} from '../../state/ui';
import { formatApiError } from '../../utils/errors';
import {
  CATEGORY_OPTIONS,
  toListingCardView,
  type ListingCardView,
} from '../../utils/format';

const PAGE_SIZE = 20;

interface HomeData {
  categories: typeof CATEGORY_OPTIONS;
  activeCategory: ListingCategory;
  activeCategoryLabel: string;
  activeCategoryHint: string;
  countText: string;
  items: ListingCardView[];
  loading: boolean;
  loadingMore: boolean;
  error: string;
  loadMoreError: string;
  nextCursor: string | null;
  hasMore: boolean;
  initialized: boolean;
  empty: boolean;
  readOnly: boolean;
  loadToken: number;
}

interface HomeMethods {
  onShow(): Promise<void>;
  loadCategory(category: ListingCategory, resetScroll?: boolean): Promise<void>;
  onCategoryTap(event: { currentTarget: { dataset: { category?: string } } }): Promise<void>;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onLoadMoreRetryTap(): Promise<void>;
  loadMore(): Promise<void>;
  onPullDownRefresh(): Promise<void>;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onSearchTap(): void;
  onGoPublishTap(): void;
  handlePageError(error: unknown, fallback: string): string;
}

function isCategory(value: string | undefined): value is ListingCategory {
  return Boolean(value && (LISTING_CATEGORIES as readonly string[]).includes(value));
}

Page<HomeData, HomeMethods>({
  data: {
    categories: CATEGORY_OPTIONS,
    activeCategory: 'TEXTBOOK',
    activeCategoryLabel: '教材课本',
    activeCategoryHint: '教材、习题册与课堂用书',
    countText: '',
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
    loadToken: 0,
  },

  async onShow() {
    if (!this.data.initialized) {
      this.setData({ loading: true, error: '' });
    }
    try {
      const user = await guardVerifiedPage();
      if (!user) {
        return;
      }
      this.setData({ readOnly: user.status === 'BANNED' });
      if (!this.data.initialized || browseState.dirty) {
        await this.loadCategory(this.data.activeCategory, false);
      }
    } catch (error) {
      this.setData({
        loading: false,
        initialized: true,
        empty: false,
        error: formatApiError(error, '首页加载失败，请稍后重试'),
      });
    }
  },

  handlePageError(error: unknown, fallback: string): string {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        wx.reLaunch({ url: LOGIN_ROUTE });
        return '';
      }
      if (error.code === 'VERIFICATION_REQUIRED') {
        wx.redirectTo({ url: VERIFICATION_ROUTE });
        return '';
      }
    }
    return formatApiError(error, fallback);
  },

  async loadCategory(category: ListingCategory, resetScroll = true) {
    const requestToken = this.data.loadToken + 1;
    const categoryMeta = CATEGORY_OPTIONS.find((item) => item.key === category);
    this.setData({
      loadToken: requestToken,
      activeCategory: category,
      activeCategoryLabel: categoryMeta?.label ?? '在售书目',
      activeCategoryHint: categoryMeta?.hint ?? '',
      countText: '',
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
    if (resetScroll && typeof wx.pageScrollTo === 'function') {
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    }
    try {
      const page = await api.listListings({ category, limit: PAGE_SIZE });
      if (this.data.loadToken !== requestToken) {
        return;
      }
      const items = page.items.map(toListingCardView);
      this.setData({
        items,
        nextCursor: page.nextCursor,
        hasMore: Boolean(page.nextCursor),
        countText: page.nextCursor ? '最新发布' : `共 ${items.length} 本`,
        loading: false,
        initialized: true,
        empty: items.length === 0,
        error: '',
        loadMoreError: '',
      });
      clearBrowseDirty();
    } catch (error) {
      if (this.data.loadToken !== requestToken) {
        return;
      }
      const message = this.handlePageError(error, '书目加载失败，请检查网络后重试');
      this.setData({
        items: [],
        loading: false,
        initialized: true,
        empty: false,
        error: message,
        nextCursor: null,
        hasMore: false,
      });
    }
  },

  async onCategoryTap(event) {
    const category = event.currentTarget.dataset.category;
    if (!isCategory(category)) {
      return;
    }
    await this.loadCategory(category, true);
  },

  async onRetryTap() {
    await this.loadCategory(this.data.activeCategory, false);
  },

  async onReachBottom() {
    await this.loadMore();
  },

  async onLoadMoreRetryTap() {
    this.setData({ loadMoreError: '' });
    await this.loadMore();
  },

  async loadMore() {
    const { loading, loadingMore, hasMore, nextCursor, loadMoreError, loadToken, activeCategory } =
      this.data;
    if (loading || loadingMore || !hasMore || !nextCursor || loadMoreError) {
      return;
    }
    const category = activeCategory;
    this.setData({ loadingMore: true, loadMoreError: '' });
    try {
      const page = await api.listListings({ category, cursor: nextCursor, limit: PAGE_SIZE });
      if (this.data.loadToken !== loadToken || this.data.activeCategory !== category) {
        return;
      }
      const seenIds = new Set(this.data.items.map((item) => item.id));
      const appended: ListingCardView[] = [];
      for (const listing of page.items) {
        if (!seenIds.has(listing.id)) {
          seenIds.add(listing.id);
          appended.push(toListingCardView(listing));
        }
      }
      const merged = [...this.data.items, ...appended];
      this.setData({
        items: merged,
        nextCursor: page.nextCursor,
        hasMore: Boolean(page.nextCursor),
        countText: page.nextCursor ? '最新发布' : `共 ${merged.length} 本`,
        loadingMore: false,
        loadMoreError: '',
      });
    } catch (error) {
      if (this.data.loadToken !== loadToken) {
        return;
      }
      const message = this.handlePageError(error, '下一页加载失败，请重试');
      this.setData({ loadingMore: false, loadMoreError: message });
    }
  },

  async onPullDownRefresh() {
    try {
      if (this.data.initialized) {
        await this.loadCategory(this.data.activeCategory, false);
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
    if (!id) {
      return;
    }
    wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(id)}` });
  },

  onSearchTap() {
    wx.navigateTo({ url: '/pages/search/index' });
  },

  onGoPublishTap() {
    setPublishPreset(this.data.activeCategory);
    wx.switchTab({ url: '/pages/publish/index' });
  },
});
