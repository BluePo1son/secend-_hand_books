import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  clearSessionState,
  currentSessionGuard,
  guardVerifiedPage,
  isSessionGuardCurrent,
  LOGIN_ROUTE,
  VERIFICATION_ROUTE,
} from '../../state/session';
import {
  toConversationItemView,
  type ConversationItemView,
} from '../../utils/chat';
import { formatApiError } from '../../utils/errors';
import { applyMessagesTabBadge } from '../../utils/tab-badge';

const PAGE_SIZE = 20;

type MessageFilter = 'ALL' | 'UNREAD';

interface MessageFilterOption {
  key: MessageFilter;
  label: string;
  count: string;
}

interface MessagesData {
  items: ConversationItemView[];
  visibleItems: ConversationItemView[];
  filter: MessageFilter;
  filters: MessageFilterOption[];
  conversationCountText: string;
  unreadConversationCount: number;
  loading: boolean;
  loadingMore: boolean;
  error: string;
  loadMoreError: string;
  nextCursor: string | null;
  hasMore: boolean;
  initialized: boolean;
  empty: boolean;
  readOnly: boolean;
  totalUnread: number;
  loadToken: number;
}

interface MessagesMethods {
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  loadPage(reset?: boolean): Promise<void>;
  refreshQuietly(): Promise<void>;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onLoadMoreRetryTap(): Promise<void>;
  loadMore(): Promise<void>;
  onPullDownRefresh(): Promise<void>;
  onFilterTap(event: { currentTarget: { dataset: { filter?: string } } }): void;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onListingCoverError(event: { currentTarget: { dataset: { id?: string } } }): void;
  onGoHomeTap(): void;
}

interface MessagesRuntime {
  generation: number;
}

const runtimes = new WeakMap<object, MessagesRuntime>();

function runtimeFor(page: object): MessagesRuntime {
  let runtime = runtimes.get(page);
  if (!runtime) {
    runtime = { generation: 0 };
    runtimes.set(page, runtime);
  }
  return runtime;
}

function isRequestLocal(page: { data: MessagesData }, generation: number, token: number): boolean {
  return runtimeFor(page).generation === generation && page.data.loadToken === token;
}

/**
 * 由完整会话列表派生看板/筛选所需的视图状态：
 * 看板「进行中会话」在还有下一页时显示 N+，避免把已加载条数误当成全部；
 * 「全部 / 未读」筛选只作用于已加载会话，不改动服务端聚合的 totalUnread。
 */
function buildListState(
  items: ConversationItemView[],
  filter: MessageFilter,
  hasMore: boolean,
): Pick<
  MessagesData,
  'visibleItems' | 'filters' | 'conversationCountText' | 'unreadConversationCount'
> {
  const unreadConversationCount = items.filter((item) => item.hasUnread).length;
  const visibleItems = filter === 'UNREAD' ? items.filter((item) => item.hasUnread) : items;
  return {
    visibleItems,
    unreadConversationCount,
    conversationCountText: `${items.length}${hasMore ? '+' : ''}`,
    filters: [
      { key: 'ALL', label: '全部', count: `${items.length}${hasMore ? '+' : ''}` },
      { key: 'UNREAD', label: '未读', count: String(unreadConversationCount) },
    ],
  };
}

function emptyListPatch() {
  return { filter: 'ALL' as MessageFilter, ...buildListState([], 'ALL', false) };
}

Page<MessagesData, MessagesMethods>({
  data: {
    items: [],
    visibleItems: [],
    filter: 'ALL',
    filters: [],
    conversationCountText: '0',
    unreadConversationCount: 0,
    loading: true,
    loadingMore: false,
    error: '',
    loadMoreError: '',
    nextCursor: null,
    hasMore: false,
    initialized: false,
    empty: false,
    readOnly: false,
    totalUnread: 0,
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
      this.setData({ readOnly: user.status === 'BANNED' });
      if (this.data.initialized && this.data.items.length > 0) {
        await this.refreshQuietly();
      } else {
        await this.loadPage(true);
      }
    } catch (error) {
      if (runtime.generation !== generation || !isSessionGuardCurrent(startGuard)) {
        return;
      }
      this.setData({
        loading: false,
        initialized: true,
        empty: false,
        error: formatApiError(error, '消息列表加载失败，请稍后重试'),
        ...emptyListPatch(),
      });
    }
  },

  onHide() {
    runtimeFor(this).generation += 1;
    this.setData({
      loadToken: this.data.loadToken + 1,
      loading: false,
      loadingMore: false,
    });
  },

  onUnload() {
    runtimeFor(this).generation += 1;
  },

  async loadPage(reset = true) {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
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
        ...emptyListPatch(),
      });
    } else {
      this.setData({ loading: true, error: '' });
    }
    try {
      const page = await api.listConversations(undefined, PAGE_SIZE);
      if (
        !isRequestLocal(this, generation, requestToken) ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const items = page.items.map((conversation) => toConversationItemView(conversation));
      const hasMore = Boolean(page.nextCursor);
      const filter: MessageFilter = items.length === 0 ? 'ALL' : this.data.filter;
      this.setData({
        items,
        filter,
        ...buildListState(items, filter, hasMore),
        nextCursor: page.nextCursor,
        hasMore,
        loading: false,
        initialized: true,
        empty: items.length === 0,
        error: '',
        loadMoreError: '',
        totalUnread: page.totalUnread,
      });
      applyMessagesTabBadge(page.totalUnread);
    } catch (error) {
      if (!isRequestLocal(this, generation, requestToken)) {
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
        empty: false,
        nextCursor: null,
        hasMore: false,
        error: formatApiError(error, '消息列表加载失败，请稍后重试'),
        ...emptyListPatch(),
      });
    }
  },

  /**
   * 已在列表页有数据时，再次回到 Tab 只做静默刷新：
   * 不置 loading、不清空当前列表，避免骨架闪烁和滚动位置跳回顶部；
   * 成功则原地替换并刷新未读角标，失败保留现有列表，用户仍可下拉重试。
   */
  async refreshQuietly() {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    const requestToken = this.data.loadToken + 1;
    this.setData({ loadToken: requestToken });
    try {
      const page = await api.listConversations(undefined, PAGE_SIZE);
      if (
        !isRequestLocal(this, generation, requestToken) ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const items = page.items.map((conversation) => toConversationItemView(conversation));
      const hasMore = Boolean(page.nextCursor);
      const filter: MessageFilter = items.length === 0 ? 'ALL' : this.data.filter;
      this.setData({
        items,
        filter,
        ...buildListState(items, filter, hasMore),
        nextCursor: page.nextCursor,
        hasMore,
        initialized: true,
        empty: items.length === 0,
        error: '',
        loadMoreError: '',
        loading: false,
        loadingMore: false,
        totalUnread: page.totalUnread,
      });
      applyMessagesTabBadge(page.totalUnread);
    } catch (error) {
      if (!isRequestLocal(this, generation, requestToken)) {
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      if (error instanceof ApiError) {
        if (error.status === 401) {
          clearSessionState(true);
          wx.reLaunch({ url: LOGIN_ROUTE });
          return;
        }
        if (error.code === 'VERIFICATION_REQUIRED') {
          wx.redirectTo({ url: VERIFICATION_ROUTE });
          return;
        }
      }
      // 静默刷新失败不做打断式提示，保留当前列表。
    }
  },

  async onRetryTap() {
    this.setData({ error: '' });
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
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    this.setData({ loadingMore: true, loadMoreError: '' });
    try {
      const page = await api.listConversations(nextCursor, PAGE_SIZE);
      if (
        !isRequestLocal(this, generation, loadToken) ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const seen = new Set(this.data.items.map((item) => item.id));
      const appended: ConversationItemView[] = [];
      for (const conversation of page.items) {
        if (!seen.has(conversation.id)) {
          seen.add(conversation.id);
          appended.push(toConversationItemView(conversation));
        }
      }
      const merged = [...this.data.items, ...appended];
      const hasMore = Boolean(page.nextCursor);
      this.setData({
        items: merged,
        ...buildListState(merged, this.data.filter, hasMore),
        nextCursor: page.nextCursor,
        hasMore,
        loadingMore: false,
        loadMoreError: '',
        totalUnread: page.totalUnread,
      });
      applyMessagesTabBadge(page.totalUnread);
    } catch (error) {
      if (!isRequestLocal(this, generation, loadToken)) {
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
        if (error.code === 'INVALID_CURSOR' && sessionCurrent) {
          await this.loadPage(true);
          return;
        }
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

  async onPullDownRefresh() {
    try {
      if (this.data.initialized) {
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

  onFilterTap(event) {
    const filter: MessageFilter = event.currentTarget.dataset.filter === 'UNREAD' ? 'UNREAD' : 'ALL';
    if (filter === this.data.filter) {
      return;
    }
    this.setData({
      filter,
      ...buildListState(this.data.items, filter, this.data.hasMore),
    });
  },

  onCardTap(event) {
    const id = event.currentTarget.dataset.id;
    if (id) {
      wx.navigateTo({ url: `/pages/chat/index?id=${encodeURIComponent(id)}` });
    }
  },

  onListingCoverError(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) {
      return;
    }
    let changed = false;
    const items = this.data.items.map((item) => {
      if (
        item.id !== id ||
        !item.listingFallbackCover ||
        item.listingCover === item.listingFallbackCover
      ) {
        return item;
      }
      changed = true;
      return { ...item, listingCover: item.listingFallbackCover };
    });
    if (!changed) {
      return;
    }
    this.setData({
      items,
      ...buildListState(items, this.data.filter, this.data.hasMore),
    });
  },

  onGoHomeTap() {
    wx.switchTab({ url: '/pages/home/index' });
  },
});
