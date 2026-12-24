import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../miniprogram/services/api';

interface HomeData {
  categories: readonly { key: string; label: string }[];
  activeCategory: string;
  activeCategoryHint: string;
  items: Array<{ id: string; title: string }>;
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

interface HomePageInstance {
  data: HomeData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onCategoryTap(event: { currentTarget: { dataset: { category?: string } } }): Promise<void>;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onLoadMoreRetryTap(): Promise<void>;
  onPullDownRefresh(): Promise<void>;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onSearchTap(): void;
  onGoPublishTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: unknown;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const buyer = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};

function makeListing(id: string, title: string, category: Listing['category'] = 'TEXTBOOK'): Listing {
  return {
    id,
    category,
    title,
    author: '同济大学数学系',
    originalPriceCents: 6800,
    priceCents: 2800,
    conditionLevel: 'LIKE_NEW_90',
    conditionNote: '仅前两章有少量铅笔标注，无缺页，封面九成新。',
    status: 'ON_SALE',
    firstPublishedAt: '2026-12-22T05:00:00.000Z',
    createdAt: '2026-12-22T06:00:00.000Z',
    updatedAt: '2026-12-22T06:00:00.000Z',
    coverPlaceholder: 'cover_textbook',
    seller: {
      id: 'seller-1',
      nickname: '林同学',
      avatarKey: 'avatar_leaf',
      verified: true,
      completedDeals: 0,
    },
  };
}

function pageResponse(items: Listing[], nextCursor: string | null = null) {
  return { statusCode: 200, data: { data: { items, nextCursor } } };
}

let pageDefinition: Omit<HomePageInstance, 'data' | 'setData'> & { data: HomeData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigations: string[];
let scrollCalls: unknown[];
let switchTabs: string[];
let stopRefreshCount: number;

function createPage(): HomePageInstance {
  const page = Object.create(pageDefinition) as HomePageInstance;
  page.data = { ...pageDefinition.data, items: [] };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

function replyMe(user: Record<string, unknown> = buyer) {
  return {
    statusCode: 200,
    data: { data: user },
  };
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'buyer-token');
  requests = [];
  navigations = [];
  scrollCalls = [];
  switchTabs = [];
  stopRefreshCount = 0;
  reply = () => {
    throw new Error('Unexpected request');
  };
  (globalThis as Record<string, unknown>).Page = (definition: typeof pageDefinition) => {
    pageDefinition = definition;
  };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => {
      requests.push(options);
      reply(options);
    },
    reLaunch: ({ url }: { url: string }) => {
      navigations.push(`reLaunch:${url}`);
    },
    redirectTo: ({ url }: { url: string }) => {
      navigations.push(`redirect:${url}`);
    },
    navigateTo: ({ url }: { url: string }) => {
      navigations.push(`navigate:${url}`);
    },
    switchTab: ({ url }: { url: string }) => {
      switchTabs.push(url);
    },
    pageScrollTo: (options: unknown) => {
      scrollCalls.push(options);
    },
    stopPullDownRefresh: () => {
      stopRefreshCount += 1;
    },
  };
  await import('../miniprogram/pages/home/index');
});

describe('four-category home page', () => {
  it('loads the default TEXTBOOK category from the real listings endpoint and maps cards', async () => {
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success(replyMe());
      } else {
        expect(request.url).toBe(
          'http://127.0.0.1:3000/api/v1/listings?category=TEXTBOOK&limit=20',
        );
        request.success(pageResponse([makeListing('a1', '高等数学'), makeListing('a2', '线性代数')], 'cursor-1'));
      }
    };
    const page = createPage();

    await page.onShow();

    expect(page.data.categories.map((item) => item.label)).toEqual([
      '教材课本',
      '考研考证',
      '小说文学',
      '工具词典',
    ]);
    expect(page.data).toMatchObject({
      activeCategory: 'TEXTBOOK',
      activeCategoryHint: '教材、习题册与课堂用书',
      loading: false,
      initialized: true,
      empty: false,
      error: '',
      nextCursor: 'cursor-1',
      hasMore: true,
      readOnly: false,
    });
    expect(page.data.items.map((item) => item.title)).toEqual(['高等数学', '线性代数']);
  });

  it('clears the list and scroll position on category switch, and ignores stale earlier responses', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success(replyMe());
      } else {
        pending.push(request);
      }
    };
    const page = createPage();
    const initial = page.onShow();
    await vi.waitFor(() => expect(pending).toHaveLength(1));

    const switching = page.onCategoryTap({
      currentTarget: { dataset: { category: 'EXAM_PREP' } },
    });
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    expect(page.data).toMatchObject({ activeCategory: 'EXAM_PREP', items: [], loading: true });
    expect(scrollCalls).toContainEqual({ scrollTop: 0, duration: 0 });
    expect(pending[1].url).toContain('category=EXAM_PREP');

    pending[1].success(pageResponse([makeListing('e1', '考研英语真题', 'EXAM_PREP')]));
    await switching;
    expect(page.data.items.map((item) => item.title)).toEqual(['考研英语真题']);

    pending[0].success(pageResponse([makeListing('t1', '高等数学', 'TEXTBOOK')]));
    await initial;
    expect(page.data.activeCategory).toBe('EXAM_PREP');
    expect(page.data.items.map((item) => item.title)).toEqual(['考研英语真题']);
  });

  it('appends pages with the opaque cursor, deduplicates ids, and stops at nextCursor=null', async () => {
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success(replyMe());
      } else if (!request.url.includes('cursor=')) {
        request.success(pageResponse([makeListing('a1', '甲'), makeListing('a2', '乙')], 'opaque+/=='));
      } else {
        expect(request.url).toBe(
          'http://127.0.0.1:3000/api/v1/listings?category=TEXTBOOK&cursor=opaque%2B%2F%3D%3D&limit=20',
        );
        request.success(pageResponse([makeListing('a2', '乙'), makeListing('a3', '丙')], null));
      }
    };
    const page = createPage();
    await page.onShow();

    await page.onReachBottom();
    expect(page.data.items.map((item) => item.id)).toEqual(['a1', 'a2', 'a3']);
    expect(page.data).toMatchObject({ hasMore: false, nextCursor: null, loadingMore: false });

    const count = requests.length;
    await page.onReachBottom();
    expect(requests).toHaveLength(count);
  });

  it('shows a dedicated empty state distinct from errors and retries failures', async () => {
    let attempt = 0;
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success(replyMe());
      } else {
        attempt += 1;
        if (attempt === 1) {
          request.success(pageResponse([], null));
        } else if (attempt === 2) {
          request.success({
            statusCode: 503,
            data: { error: { code: 'SERVICE_UNAVAILABLE', message: '维护中', requestId: 'rid-1' } },
          });
        } else {
          request.success(pageResponse([makeListing('a1', '恢复后的书')]));
        }
      }
    };
    const page = createPage();
    await page.onShow();
    expect(page.data).toMatchObject({ empty: true, error: '', items: [], loading: false });

    await page.onCategoryTap({ currentTarget: { dataset: { category: 'TEXTBOOK' } } });
    expect(page.data.empty).toBe(false);
    expect(page.data.error).toContain('服务暂时不可用');
    expect(page.data.error).toContain('rid-1');
    expect(page.data.loading).toBe(false);

    await page.onRetryTap();
    expect(page.data).toMatchObject({ empty: false, error: '', loading: false });
    expect(page.data.items.map((item) => item.title)).toEqual(['恢复后的书']);
  });

  it('stops the refresh indicator and opens clearly separated placeholder / detail routes', async () => {
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success(replyMe());
      } else {
        request.success(pageResponse([makeListing('a1', '高等数学')]));
      }
    };
    const page = createPage();
    await page.onShow();

    await page.onPullDownRefresh();
    expect(stopRefreshCount).toBe(1);
    expect(requests.filter((item) => item.url.includes('/listings')).length).toBe(2);

    page.onCardTap({ currentTarget: { dataset: { id: 'id with/slash' } } });
    page.onSearchTap();
    page.onGoPublishTap();
    expect(navigations).toEqual([
      'navigate:/pages/detail/index?id=id%20with%2Fslash',
      'navigate:/pages/search/index',
    ]);
    expect(switchTabs).toEqual(['/pages/publish/index']);
  });
});
