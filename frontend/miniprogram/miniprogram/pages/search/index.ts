import type { Listing } from '../../services/api';
import { ApiError } from '../../services/api-client';
import { api, runtimeStorage } from '../../services/runtime';
import {
  clearSessionState,
  currentSessionGuard,
  guardVerifiedPage,
  isSessionGuardCurrent,
  LOGIN_ROUTE,
  VERIFICATION_ROUTE,
} from '../../state/session';
import { formatApiError } from '../../utils/errors';
import {
  toListingCardView,
  type ListingCardView,
} from '../../utils/format';
import {
  createSearchHistoryStore,
  splitSearchTitleHighlight,
  validateSearchQuery,
  type SearchTitleHighlight,
} from '../../utils/search';

const PAGE_SIZE = 20;

interface SearchResultView extends ListingCardView {
  titleHighlight: SearchTitleHighlight | null;
}

interface SearchData {
  keyword: string;
  normalizedKeyword: string;
  resultCountText: string;
  history: string[];
  items: SearchResultView[];
  loading: boolean;
  loadingMore: boolean;
  error: string;
  loadMoreError: string;
  nextCursor: string | null;
  hasMore: boolean;
  initialized: boolean;
  searched: boolean;
  empty: boolean;
  readOnly: boolean;
  fieldError: string;
  ownerId: string;
  loadToken: number;
}

interface SearchMethods {
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  onKeywordInput(event: { detail: { value: string } }): void;
  onClearKeywordTap(): void;
  onFocusKeywordTap(): void;
  onSearchTap(): Promise<void>;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onLoadMoreRetryTap(): Promise<void>;
  onHistoryTap(event: { currentTarget: { dataset: { term?: string } } }): Promise<void>;
  onClearHistoryTap(): Promise<void>;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onGoHomeTap(): void;
  performSearch(raw: string, recordHistory: boolean): Promise<void>;
  loadMore(): Promise<void>;
}

interface SearchRuntime {
  generation: number;
}

const runtimes = new WeakMap<object, SearchRuntime>();

function runtimeFor(page: object): SearchRuntime {
  let runtime = runtimes.get(page);
  if (!runtime) {
    runtime = { generation: 0 };
    runtimes.set(page, runtime);
  }
  return runtime;
}

function historyStoreFor(ownerId: string) {
  return createSearchHistoryStore({ ownerId, storage: runtimeStorage });
}

function toSearchResultView(listing: Listing, normalizedQuery: string): SearchResultView {
  return {
    ...toListingCardView(listing),
    titleHighlight: splitSearchTitleHighlight(listing.title, normalizedQuery),
  };
}

Page<SearchData, SearchMethods>({
  data: {
    keyword: '',
    normalizedKeyword: '',
    resultCountText: '',
    history: [],
    items: [],
    loading: false,
    loadingMore: false,
    error: '',
    loadMoreError: '',
    nextCursor: null,
    hasMore: false,
    initialized: false,
    searched: false,
    empty: false,
    readOnly: false,
    fieldError: '',
    ownerId: '',
    loadToken: 0,
  },

  async onShow() {
    const runtime = runtimeFor(this);
    const generation = runtime.generation + 1;
    runtime.generation = generation;
    const startGuard = currentSessionGuard();
    try {
      const user = await guardVerifiedPage();
      if (!user || runtime.generation !== generation) {
        return;
      }
      const switchedUser = this.data.ownerId !== user.id;
      const history = historyStoreFor(user.id).load();
      if (switchedUser) {
        this.setData({
          ownerId: user.id,
          readOnly: user.status === 'BANNED',
          history,
          keyword: '',
          normalizedKeyword: '',
          resultCountText: '',
          items: [],
          loading: false,
          loadingMore: false,
          error: '',
          loadMoreError: '',
          nextCursor: null,
          hasMore: false,
          initialized: false,
          searched: false,
          empty: false,
          fieldError: '',
          loadToken: 0,
        });
      } else {
        this.setData({
          ownerId: user.id,
          readOnly: user.status === 'BANNED',
          history,
        });
      }
    } catch (error) {
      if (runtime.generation !== generation || !isSessionGuardCurrent(startGuard)) {
        return;
      }
      this.setData({
        loading: false,
        error: formatApiError(error, '搜索页加载失败，请稍后重试'),
      });
    }
  },

  onHide() {
    runtimeFor(this).generation += 1;
    if (this.data.loading || this.data.loadingMore) {
      this.setData({ loading: false, loadingMore: false });
    }
  },

  onUnload() {
    runtimeFor(this).generation += 1;
  },

  onKeywordInput(event) {
    this.setData({ keyword: event.detail.value, fieldError: '' });
  },

  onClearKeywordTap() {
    this.setData({
      keyword: '',
      fieldError: '',
      loadToken: this.data.loadToken + 1,
      searched: false,
      items: [],
      empty: false,
      error: '',
      loading: false,
      loadingMore: false,
      resultCountText: '',
    });
  },

  onFocusKeywordTap() {
    this.setData({
      loadToken: this.data.loadToken + 1,
      searched: false,
      items: [],
      empty: false,
      error: '',
      loading: false,
      loadingMore: false,
      resultCountText: '',
    });
  },

  async onSearchTap() {
    await this.performSearch(this.data.keyword, true);
  },

  async performSearch(raw, recordHistory) {
    const validation = validateSearchQuery(raw);
    if (!validation.ok) {
      this.setData({ fieldError: validation.message });
      return;
    }
    if (!this.data.ownerId) {
      await this.onShow();
      if (!this.data.ownerId) {
        return;
      }
    }
    const history = recordHistory
      ? historyStoreFor(this.data.ownerId).add(validation.normalized)
      : this.data.history;
    const requestOwnerId = this.data.ownerId;
    const requestGuard = currentSessionGuard();
    const generation = runtimeFor(this).generation;
    const loadToken = this.data.loadToken + 1;
    this.setData({
      loadToken,
      normalizedKeyword: validation.normalized,
      resultCountText: '',
      history,
      fieldError: '',
      items: [],
      loading: true,
      loadingMore: false,
      error: '',
      loadMoreError: '',
      nextCursor: null,
      hasMore: false,
      initialized: false,
      searched: false,
      empty: false,
    });
    try {
      const page = await api.searchListings(validation.normalized, undefined, PAGE_SIZE);
      if (
        this.data.loadToken !== loadToken ||
        this.data.ownerId !== requestOwnerId ||
        runtimeFor(this).generation !== generation ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const items = page.items.map((listing) =>
        toSearchResultView(listing, validation.normalized),
      );
      this.setData({
        items,
        nextCursor: page.nextCursor,
        hasMore: Boolean(page.nextCursor),
        resultCountText: page.nextCursor ? `已显示 ${items.length} 本` : `${items.length} 本在售`,
        loading: false,
        initialized: true,
        searched: true,
        empty: items.length === 0,
        error: '',
      });
    } catch (error) {
      if (
        this.data.loadToken !== loadToken ||
        this.data.ownerId !== requestOwnerId ||
        runtimeFor(this).generation !== generation
      ) {
        return;
      }
      const sessionCurrent = isSessionGuardCurrent(requestGuard);
      if (error instanceof ApiError) {
        if (error.status === 401 && (error.tokenInvalidated || sessionCurrent)) {
          clearSessionState(true);
          wx.reLaunch({ url: LOGIN_ROUTE });
          return;
        }
        if (error.code === 'VERIFICATION_REQUIRED' && sessionCurrent) {
          wx.redirectTo({ url: VERIFICATION_ROUTE });
          return;
        }
      }
      if (!sessionCurrent) {
        return;
      }
      this.setData({
        items: [],
        loading: false,
        initialized: true,
        searched: true,
        empty: false,
        error: formatApiError(error, '搜索失败，请检查网络后重试'),
      });
    }
  },

  async onRetryTap() {
    if (!this.data.ownerId) {
      await this.onShow();
      return;
    }
    const term = this.data.normalizedKeyword || this.data.keyword;
    await this.performSearch(term, false);
  },

  async onReachBottom() {
    await this.loadMore();
  },

  async onLoadMoreRetryTap() {
    this.setData({ loadMoreError: '' });
    await this.loadMore();
  },

  async loadMore() {
    const {
      loading,
      loadingMore,
      hasMore,
      nextCursor,
      loadMoreError,
      loadToken,
      normalizedKeyword,
    } = this.data;
    if (loading || loadingMore || !hasMore || !nextCursor || loadMoreError) {
      return;
    }
    const query = normalizedKeyword;
    const requestOwnerId = this.data.ownerId;
    const requestGuard = currentSessionGuard();
    const generation = runtimeFor(this).generation;
    this.setData({ loadingMore: true, loadMoreError: '' });
    try {
      const page = await api.searchListings(query, nextCursor, PAGE_SIZE);
      if (
        this.data.loadToken !== loadToken ||
        this.data.ownerId !== requestOwnerId ||
        runtimeFor(this).generation !== generation ||
        !isSessionGuardCurrent(requestGuard) ||
        this.data.normalizedKeyword !== query
      ) {
        return;
      }
      const seen = new Set(this.data.items.map((item) => item.id));
      const appended: SearchResultView[] = [];
      for (const listing of page.items) {
        if (!seen.has(listing.id)) {
          seen.add(listing.id);
          appended.push(toSearchResultView(listing, query));
        }
      }
      const merged = [...this.data.items, ...appended];
      this.setData({
        items: merged,
        nextCursor: page.nextCursor,
        hasMore: Boolean(page.nextCursor),
        resultCountText: page.nextCursor ? `已显示 ${merged.length} 本` : `${merged.length} 本在售`,
        loadingMore: false,
        loadMoreError: '',
      });
    } catch (error) {
      if (
        this.data.loadToken !== loadToken ||
        this.data.ownerId !== requestOwnerId ||
        runtimeFor(this).generation !== generation
      ) {
        return;
      }
      const sessionCurrent = isSessionGuardCurrent(requestGuard);
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        (error.tokenInvalidated || sessionCurrent)
      ) {
        clearSessionState(true);
        wx.reLaunch({ url: LOGIN_ROUTE });
        return;
      }
      if (!sessionCurrent) {
        return;
      }
      this.setData({
        loadingMore: false,
        loadMoreError: formatApiError(error, '下一页加载失败，请重试'),
      });
    }
  },

  async onHistoryTap(event) {
    const term = event.currentTarget.dataset.term;
    if (!term) {
      return;
    }
    this.setData({ keyword: term, fieldError: '' });
    await this.performSearch(term, true);
  },

  async onClearHistoryTap() {
    if (!this.data.ownerId || this.data.history.length === 0) {
      return;
    }
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: '清空搜索历史',
        content: '确定清空本机上的全部搜索历史吗？此操作不可恢复，但不会影响任何书目。',
        confirmText: '清空',
        cancelText: '取消',
        success: (result) => resolve(Boolean(result.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) {
      return;
    }
    historyStoreFor(this.data.ownerId).clear();
    this.setData({ history: [] });
  },

  onCardTap(event) {
    const id = event.currentTarget.dataset.id;
    if (id) {
      wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(id)}` });
    }
  },

  onGoHomeTap() {
    wx.switchTab({ url: '/pages/home/index' });
  },
});
