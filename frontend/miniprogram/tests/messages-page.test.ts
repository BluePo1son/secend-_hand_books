import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationView } from '../miniprogram/services/api';
import type { PublicUser } from '../miniprogram/services/api-client';
import { unreadBadgeText } from '../miniprogram/utils/tab-badge';

interface MessagesData {
  items: Array<{
    id: string;
    counterpartName: string;
    listingTitle: string;
    listingCover: string;
    listingFallbackCover: string;
    preview: string;
    unreadCount: number;
    hasUnread: boolean;
  }  >;
  visibleItems: Array<{ id: string; hasUnread: boolean }>;
  filter: 'ALL' | 'UNREAD';
  filters: Array<{ key: string; label: string; count: string }>;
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

interface MessagesPageInstance {
  data: MessagesData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onLoadMoreRetryTap(): Promise<void>;
  onPullDownRefresh(): Promise<void>;
  onFilterTap(event: { currentTarget: { dataset: { filter?: string } } }): void;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onListingCoverError(event: { currentTarget: { dataset: { id?: string } } }): void;
  onGoHomeTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const buyer: PublicUser = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};

function makeConversation(
  id: string,
  overrides: Partial<ConversationView> = {},
): ConversationView {
  return {
    id,
    listingId: 'listing-1',
    buyerId: buyer.id,
    sellerId: 'seller-1',
    isDraft: false,
    lastEntryId: '3',
    lastEntryAt: '2026-12-23T02:00:00.000Z',
    lastEntryKind: 'TEXT',
    lastEntryPreview: '好的，今晚七点方便吗？',
    unreadCount: 1,
    listing: {
      id: 'listing-1',
      title: '高等数学（第七版）上册',
      priceCents: 2800,
      status: 'ON_SALE',
      category: 'TEXTBOOK',
      coverPlaceholder: 'cover_textbook',
    },
    counterpart: {
      id: 'seller-1',
      nickname: '林同学',
      avatarKey: 'avatar_leaf',
    },
    ...overrides,
  };
}

function conversationsResponse(
  items: ConversationView[],
  totalUnread: number,
  nextCursor: string | null = null,
) {
  return {
    statusCode: 200,
    data: { data: { items, nextCursor }, meta: { totalUnread } },
  };
}

let definition: Omit<MessagesPageInstance, 'data' | 'setData'> & { data: MessagesData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigation: string[];
let switchTabs: string[];
let setBadge: ReturnType<typeof vi.fn>;
let removeBadge: ReturnType<typeof vi.fn>;
let stopRefreshCount: number;

function createPage(): MessagesPageInstance {
  const page = Object.create(definition) as MessagesPageInstance;
  page.data = { ...definition.data, items: [] };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

function serveMe(user: PublicUser | Record<string, unknown> = buyer) {
  return (request: RequestOptions) => {
    if (request.url.endsWith('/me')) {
      request.success({ statusCode: 200, data: { data: user } });
      return true;
    }
    return false;
  };
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'buyer-token');
  requests = [];
  navigation = [];
  switchTabs = [];
  stopRefreshCount = 0;
  setBadge = vi.fn();
  removeBadge = vi.fn();
  reply = () => {
    throw new Error('Unexpected request');
  };
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => {
    definition = value;
  };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => {
      requests.push(options);
      reply(options);
    },
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
    redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`),
    switchTab: ({ url }: { url: string }) => switchTabs.push(url),
    showModal: vi.fn(),
    showToast: vi.fn(),
    pageScrollTo: vi.fn(),
    stopPullDownRefresh: () => {
      stopRefreshCount += 1;
    },
    setTabBarBadge: setBadge,
    removeTabBarBadge: removeBadge,
  };
  await import('../miniprogram/pages/messages/index');
});

describe('messages tab conversation list', () => {
  it('redirects an unauthenticated direct entry without calling conversation APIs or changing badge', async () => {
    storage.delete('shuxiang.session.token');
    const page = createPage();

    await page.onShow();

    expect(navigation).toEqual(['reLaunch:/pages/index/index']);
    expect(requests).toHaveLength(0);
    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
  });

  it('loads real conversations and uses meta.totalUnread for the messages tab badge', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      expect(request.url).toBe('http://127.0.0.1:3000/api/v1/conversations?limit=20');
      request.success(
        conversationsResponse(
          [
            makeConversation('conversation-1', { unreadCount: 1 }),
            makeConversation('conversation-2', { unreadCount: 2, isDraft: false }),
          ],
          9,
        ),
      );
    };
    const page = createPage();

    await page.onShow();

    expect(page.data).toMatchObject({
      loading: false,
      error: '',
      empty: false,
      totalUnread: 9,
      readOnly: false,
    });
    expect(page.data.items[0]).toMatchObject({
      id: 'conversation-1',
      counterpartName: '林同学',
      listingTitle: '高等数学（第七版）上册',
      preview: '好的，今晚七点方便吗？',
      unreadCount: 1,
      hasUnread: true,
    });
    // The badge uses the server aggregate, never the sum of the current page.
    expect(setBadge).toHaveBeenCalledWith(
      expect.objectContaining({ index: 2, text: '9' }),
    );
    expect(setBadge.mock.invocationCallOrder[0]).toBeGreaterThan(
      removeBadge.mock.invocationCallOrder[0] ?? -1,
    );
  });

  it('removes the tab badge on a successful empty response and shows the dedicated empty state', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success(conversationsResponse([], 0));
    };
    const page = createPage();

    await page.onShow();

    expect(page.data).toMatchObject({ empty: true, items: [], error: '', totalUnread: 0 });
    expect(removeBadge).toHaveBeenCalledWith(expect.objectContaining({ index: 2 }));
    expect(setBadge).not.toHaveBeenCalled();
  });

  it('appends pages with the opaque cursor, deduplicates ids and refreshes the aggregate badge', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      if (!request.url.includes('cursor=')) {
        request.success(
          conversationsResponse([makeConversation('c1'), makeConversation('c2')], 3, 'next+/=='),
        );
      } else {
        expect(request.url).toBe(
          'http://127.0.0.1:3000/api/v1/conversations?cursor=next%2B%2F%3D%3D&limit=20',
        );
        request.success(
          conversationsResponse([makeConversation('c2'), makeConversation('c3')], 5),
        );
      }
    };
    const page = createPage();
    await page.onShow();

    await page.onReachBottom();

    expect(page.data.items.map((item) => item.id)).toEqual(['c1', 'c2', 'c3']);
    expect(page.data).toMatchObject({ totalUnread: 5, hasMore: false, nextCursor: null });
    expect(setBadge).toHaveBeenLastCalledWith(expect.objectContaining({ index: 2, text: '5' }));
  });

  it('distinguishes load failure from empty, retries, refreshes on pull-down, and opens chat', async () => {
    let attempt = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      attempt += 1;
      if (attempt === 1) {
        request.success({
          statusCode: 503,
          data: { error: { code: 'SERVICE_UNAVAILABLE', message: '维护中', requestId: 'rid-m' } },
        });
      } else if (attempt === 2) {
        request.success(conversationsResponse([], 0));
      } else {
        request.success(conversationsResponse([makeConversation('c1')], 1));
      }
    };
    const page = createPage();
    await page.onShow();
    expect(page.data).toMatchObject({ loading: false, empty: false, items: [] });
    expect(page.data.error).toContain('rid-m');
    await page.onRetryTap();
    expect(page.data).toMatchObject({ empty: true, error: '' });

    await page.onPullDownRefresh();
    expect(stopRefreshCount).toBe(1);
    expect(page.data.items.map((item) => item.id)).toEqual(['c1']);

    page.onCardTap({ currentTarget: { dataset: { id: 'c1' } } });
    page.onGoHomeTap();
    expect(navigation).toEqual(['navigate:/pages/chat/index?id=c1']);
    expect(switchTabs).toEqual(['/pages/home/index']);
  });

  it('caps the badge display at 99+', () => {
    expect(unreadBadgeText(0)).toBe('0');
    expect(unreadBadgeText(99)).toBe('99');
    expect(unreadBadgeText(100)).toBe('99+');
  });

  it('falls back a conversation cover to the platform cover after a runtime image error', async () => {
    const base = makeConversation('c1');
    const sellerCover = makeConversation('c1', {
      listing: {
        ...base.listing,
        coverSource: 'SELLER',
        coverImageKey: '/uploads/listings/seller-1/a.jpg',
      },
    });
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success(conversationsResponse([sellerCover], 0));
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.items[0]).toMatchObject({
      listingCover: 'http://127.0.0.1:3000/uploads/listings/seller-1/a.jpg',
      listingFallbackCover: '/assets/covers/real_gaoshu.jpg',
    });

    page.onListingCoverError({ currentTarget: { dataset: { id: 'c1' } } });

    expect(page.data.items[0].listingCover).toBe('/assets/covers/real_gaoshu.jpg');
  });

  it('ignores a previous account late conversation success and keeps only the new account list and badge', async () => {
    let activeUser: PublicUser | Record<string, unknown> = buyer;
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe(activeUser)(request)) return;
      pending.push(request);
    };
    const page = createPage();
    const firstShow = page.onShow();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(pending[0].header.Authorization).toBe('Bearer buyer-token');

    const { setSessionUser } = await import('../miniprogram/state/session');
    const userB = { ...buyer, id: 'seller-b', nickname: '王同学', avatarKey: 'avatar_leaf' };
    storage.set('shuxiang.session.token', 'token-b');
    setSessionUser(userB);
    setBadge.mockClear();
    removeBadge.mockClear();

    pending[0].success(
      conversationsResponse([makeConversation('a-conversation')], 7),
    );
    await firstShow;
    expect(page.data).toMatchObject({
      items: [],
      totalUnread: 0,
    });
    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();

    activeUser = userB;
    reply = (request) => {
      if (serveMe(activeUser)(request)) return;
      request.success(conversationsResponse([makeConversation('b-conversation')], 2));
    };
    await page.onShow();
    expect(page.data.items.map((item) => item.id)).toEqual(['b-conversation']);
    expect(page.data.totalUnread).toBe(2);
    expect(setBadge).toHaveBeenLastCalledWith(expect.objectContaining({ index: 2, text: '2' }));
  });

  it('ignores an old account late 401 failure without redirecting or clearing the new token', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      pending.push(request);
    };
    const page = createPage();
    const firstShow = page.onShow();
    await vi.waitFor(() => expect(pending).toHaveLength(1));

    const { setSessionUser } = await import('../miniprogram/state/session');
    storage.set('shuxiang.session.token', 'new-account-token');
    setSessionUser({ ...buyer, id: 'buyer-b', nickname: '王同学' });
    setBadge.mockClear();
    removeBadge.mockClear();
    pending[0].success({
      statusCode: 401,
      data: {
        error: { code: 'AUTH_INVALID_SESSION', message: '旧登录失效', requestId: 'req-old-msg' },
      },
    });
    await firstShow;

    expect(storage.get('shuxiang.session.token')).toBe('new-account-token');
    expect(navigation).toEqual([]);
    expect(page.data).toMatchObject({ items: [], totalUnread: 0 });
    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
  });

  it('invalidates an in-flight conversation list load on onHide', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      pending.push(request);
    };
    const page = createPage();
    const show = page.onShow();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    setBadge.mockClear();
    removeBadge.mockClear();

    page.onHide();
    expect(page.data).toMatchObject({ loading: false, loadingMore: false });
    pending[0].success(conversationsResponse([makeConversation('stale')], 8));
    await show;

    expect(page.data).toMatchObject({ items: [], totalUnread: 0 });
    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
  });

  it('invalidates an in-flight conversation list load on onUnload', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      pending.push(request);
    };
    const page = createPage();
    const show = page.onShow();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    setBadge.mockClear();
    removeBadge.mockClear();

    page.onUnload();
    pending[0].success(conversationsResponse([makeConversation('stale')], 8));
    await show;

    expect(page.data).toMatchObject({ items: [], totalUnread: 0 });
    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
  });

  it('refreshes in place on re-entry without clearing the list or flashing loading', async () => {
    let round = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      round += 1;
      request.success(
        conversationsResponse(
          [
            makeConversation(`c${round}`, {
              unreadCount: round === 1 ? 2 : 0,
              lastEntryPreview: round === 1 ? '第一条' : '补充的新回复',
            }),
          ],
          round === 1 ? 2 : 0,
        ),
      );
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.items.map((item) => item.id)).toEqual(['c1']);
    expect(page.data.totalUnread).toBe(2);

    const patches: Record<string, unknown>[] = [];
    const baseSetData = page.setData;
    page.setData = (patch) => {
      patches.push(patch);
      baseSetData(patch);
    };

    await page.onShow();

    expect(patches.every((patch) => patch.loading !== true)).toBe(true);
    expect(
      patches.every((patch) => !(Array.isArray(patch.items) && patch.items.length === 0)),
    ).toBe(true);
    expect(page.data.items).toHaveLength(1);
    expect(page.data.items[0]).toMatchObject({
      id: 'c2',
      preview: '补充的新回复',
      hasUnread: false,
    });
    expect(page.data.totalUnread).toBe(0);
    expect(removeBadge).toHaveBeenCalledWith(expect.objectContaining({ index: 2 }));
  });

  it('keeps the current list when a quiet refresh fails', async () => {
    let round = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      round += 1;
      if (round === 1) {
        request.success(conversationsResponse([makeConversation('c1')], 1));
      } else {
        request.success({
          statusCode: 503,
          data: { error: { code: 'SERVICE_UNAVAILABLE', message: '维护中', requestId: 'rid-quiet' } },
        });
      }
    };
    const page = createPage();
    await page.onShow();

    await page.onShow();

    expect(page.data.items.map((item) => item.id)).toEqual(['c1']);
    expect(page.data).toMatchObject({ loading: false, error: '', totalUnread: 1 });
  });

  it('filters to unread conversations locally and keeps the chosen filter across quiet refreshes', async () => {
    let round = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      round += 1;
      request.success(
        conversationsResponse(
          [
            makeConversation('c1', {
              unreadCount: round === 1 ? 2 : 0,
              lastEntryPreview: round === 1 ? '未读留言' : '已回复',
            }),
            makeConversation('c2', { unreadCount: 0, lastEntryPreview: '已读留言' }),
          ],
          round === 1 ? 2 : 0,
          round === 1 ? 'opaque-next' : null,
        ),
      );
    };
    const page = createPage();
    await page.onShow();

    expect(page.data).toMatchObject({
      filter: 'ALL',
      conversationCountText: '2+',
      unreadConversationCount: 1,
    });
    expect(page.data.visibleItems.map((item) => item.id)).toEqual(['c1', 'c2']);
    expect(page.data.filters).toEqual([
      { key: 'ALL', label: '全部', count: '2+' },
      { key: 'UNREAD', label: '未读', count: '1' },
    ]);

    page.onFilterTap({ currentTarget: { dataset: { filter: 'UNREAD' } } });
    expect(page.data.filter).toBe('UNREAD');
    expect(page.data.visibleItems.map((item) => item.id)).toEqual(['c1']);

    await page.onShow();
    expect(page.data.filter).toBe('UNREAD');
    expect(page.data.items).toHaveLength(2);
    expect(page.data.visibleItems).toEqual([]);
    expect(page.data.unreadConversationCount).toBe(0);

    page.onFilterTap({ currentTarget: { dataset: { filter: 'ALL' } } });
    expect(page.data.visibleItems.map((item) => item.id)).toEqual(['c1', 'c2']);

    page.onFilterTap({ currentTarget: { dataset: { filter: 'ALL' } } });
    expect(page.data.filter).toBe('ALL');
  });

  it('still clears the current session and redirects when the active token gets a 401', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success({
        statusCode: 401,
        data: {
          error: { code: 'AUTH_INVALID_SESSION', message: '登录失效', requestId: 'req-current-401' },
        },
      });
    };
    const page = createPage();

    await page.onShow();

    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(navigation).toEqual(['reLaunch:/pages/index/index']);
  });
});
