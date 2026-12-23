import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../miniprogram/services/api';

interface SearchData {
  keyword: string;
  history: string[];
  items: Array<{
    id: string;
    title: string;
    cover: string;
    titleHighlight: { prefix: string; match: string; suffix: string } | null;
  }>;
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
  normalizedKeyword: string;
  ownerId: string;
  loadToken: number;
}

interface SearchPageInstance {
  data: SearchData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  onKeywordInput(event: { detail: { value: string } }): void;
  onSearchTap(): Promise<void>;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onLoadMoreRetryTap(): Promise<void>;
  onHistoryTap(event: { currentTarget: { dataset: { term?: string } } }): Promise<void>;
  onClearHistoryTap(): Promise<void>;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onGoHomeTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};
type ModalOptions = {
  title: string;
  content: string;
  success(result: { confirm: boolean; cancel: boolean }): void;
};

const buyer = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};
const historyKey = 'shuxiang.search.history.buyer-1';

function makeListing(id: string, title: string): Listing {
  return {
    id,
    category: 'TEXTBOOK',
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

function searchPageOf(items: Listing[], nextCursor: string | null = null) {
  return { statusCode: 200, data: { data: { items, nextCursor } } };
}

let definition: Omit<SearchPageInstance, 'data' | 'setData'> & { data: SearchData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigation: string[];
let switchTabs: string[];
let modals: ModalOptions[];

function createPage(): SearchPageInstance {
  const page = Object.create(definition) as SearchPageInstance;
  page.data = { ...definition.data, history: [], items: [] };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

function meReply(request: RequestOptions, user: Record<string, unknown> = buyer): boolean {
  if (request.url.endsWith('/me')) {
    request.success({ statusCode: 200, data: { data: user } });
    return true;
  }
  return false;
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'buyer-token');
  requests = [];
  navigation = [];
  switchTabs = [];
  modals = [];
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
    pageScrollTo: vi.fn(),
    showModal: (options: ModalOptions) => modals.push(options),
  };
  await import('../miniprogram/pages/search/index');
});

describe('title search page', () => {
  it('guards the page and loads only the current user local history before searching', async () => {
    storage.set(historyKey, JSON.stringify(['线性代数', '活着']));
    reply = (request) => {
      if (meReply(request)) return;
      throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();

    await page.onShow();

    expect(page.data).toMatchObject({
      ownerId: buyer.id,
      readOnly: false,
      history: ['线性代数', '活着'],
      searched: false,
      loading: false,
    });
    expect(requests.map((request) => request.url)).toEqual(['http://127.0.0.1:3000/api/v1/me']);
  });

  it('keeps history empty when the current user has no local history and clear is a no-op', async () => {
    reply = meReply;
    const page = createPage();

    await page.onShow();
    expect(page.data.history).toEqual([]);
    await page.onClearHistoryTap();

    expect(modals).toEqual([]);
    expect(page.data.history).toEqual([]);
    expect(requests.map((request) => request.url)).toEqual(['http://127.0.0.1:3000/api/v1/me']);
  });

  it('rejects empty and overlong normalized input locally without requesting search or changing history', async () => {
    reply = (request) => {
      if (meReply(request)) return;
      throw new Error(`Unexpected ${request.url}`);
    };
    const page = createPage();
    await page.onShow();

    page.onKeywordInput({ detail: { value: '   \n ' } });
    await page.onSearchTap();
    expect(page.data.fieldError).toContain('请输入');
    expect(requests).toHaveLength(1);

    page.onKeywordInput({ detail: { value: '📚'.repeat(31) } });
    await page.onSearchTap();
    expect(page.data.fieldError).toContain('30');
    expect(requests).toHaveLength(1);
    expect(page.data.history).toEqual([]);
  });

  it('normalizes a submitted title, records local history, renders real cards and keeps the opaque cursor', async () => {
    reply = (request) => {
      if (meReply(request)) return;
      expect(request.url).toBe(
        'http://127.0.0.1:3000/api/v1/search?q=linear%20algebra%20%E7%BA%BF%E6%80%A7&limit=20',
      );
      request.success(
        searchPageOf(
          [makeListing('a1', 'Linear Algebra 线性代数'), makeListing('a2', '线性代数习题')],
          'opaque-cursor',
        ),
      );
    };
    const page = createPage();
    await page.onShow();
    page.onKeywordInput({ detail: { value: '  ＬＩＮＥＡＲ　  ALGEBRA\n 线性 ' } });

    await page.onSearchTap();

    expect(page.data).toMatchObject({
      normalizedKeyword: 'linear algebra 线性',
      searched: true,
      loading: false,
      error: '',
      empty: false,
      nextCursor: 'opaque-cursor',
      hasMore: true,
      history: ['linear algebra 线性'],
      fieldError: '',
    });
    expect(page.data.items.map((item) => item.title)).toEqual([
      'Linear Algebra 线性代数',
      '线性代数习题',
    ]);
    expect(page.data.items[0].cover).toBe('/assets/covers/cover_textbook.png');
    expect(page.data.items[0].titleHighlight).toEqual({
      prefix: '',
      match: 'Linear Algebra 线性',
      suffix: '代数',
    });
    expect(storage.get(historyKey)).toBe(JSON.stringify(['linear algebra 线性']));
  });

  it('searches again when a history chip is tapped and moves that normalized term to the front', async () => {
    storage.set(historyKey, JSON.stringify(['活着', '线性代数']));
    reply = (request) => {
      if (meReply(request)) return;
      expect(request.url).toContain('q=%E7%BA%BF%E6%80%A7%E4%BB%A3%E6%95%B0');
      request.success(searchPageOf([], null));
    };
    const page = createPage();
    await page.onShow();

    await page.onHistoryTap({ currentTarget: { dataset: { term: '线性代数' } } });

    expect(page.data.keyword).toBe('线性代数');
    expect(page.data.history).toEqual(['线性代数', '活着']);
    expect(page.data).toMatchObject({ searched: true, empty: true, error: '', items: [] });
  });

  it('requires confirmation before clearing only this user history', async () => {
    storage.set(historyKey, JSON.stringify(['活着']));
    reply = meReply;
    const page = createPage();
    await page.onShow();

    const cancelled = page.onClearHistoryTap();
    expect(modals[0].title).toContain('清空');
    modals[0].success({ confirm: false, cancel: true });
    await cancelled;
    expect(page.data.history).toEqual(['活着']);

    const confirmed = page.onClearHistoryTap();
    modals[1].success({ confirm: true, cancel: false });
    await confirmed;
    expect(page.data.history).toEqual([]);
    expect(storage.has(historyKey)).toBe(false);
  });

  it('keeps network/API failure distinct from a successful no-result state and supports retry', async () => {
    let searchAttempt = 0;
    reply = (request) => {
      if (meReply(request)) return;
      searchAttempt += 1;
      if (searchAttempt === 1) {
        request.success({
          statusCode: 503,
          data: { error: { code: 'SERVICE_UNAVAILABLE', message: '维护中', requestId: 'rid-s' } },
        });
      } else {
        request.success(searchPageOf([], null));
      }
    };
    const page = createPage();
    await page.onShow();
    page.onKeywordInput({ detail: { value: '不存在的书' } });
    await page.onSearchTap();

    expect(page.data).toMatchObject({ loading: false, empty: false, items: [] });
    expect(page.data.error).toContain('rid-s');

    await page.onShow();
    expect(page.data).toMatchObject({ loading: false, empty: false, items: [] });
    expect(page.data.error).toContain('rid-s');
    expect(page.data.searched).toBe(true);

    await page.onRetryTap();
    expect(page.data).toMatchObject({
      error: '',
      empty: true,
      searched: true,
      loading: false,
      history: ['不存在的书'],
    });
  });

  it('appends paginated results with the exact cursor and deduplicates ids', async () => {
    reply = (request) => {
      if (meReply(request)) return;
      if (!request.url.includes('cursor=')) {
        request.success(searchPageOf([makeListing('a1', '甲'), makeListing('a2', '乙')], 'next+/=='));
      } else {
        expect(request.url).toBe(
          'http://127.0.0.1:3000/api/v1/search?q=%E6%95%B0%E5%AD%A6&cursor=next%2B%2F%3D%3D&limit=20',
        );
        request.success(searchPageOf([makeListing('a2', '乙'), makeListing('a3', '丙')], null));
      }
    };
    const page = createPage();
    await page.onShow();
    page.onKeywordInput({ detail: { value: '数学' } });
    await page.onSearchTap();

    await page.onReachBottom();
    expect(page.data.items.map((item) => item.id)).toEqual(['a1', 'a2', 'a3']);
    expect(page.data).toMatchObject({ hasMore: false, nextCursor: null, loadingMore: false });
    const count = requests.length;
    await page.onReachBottom();
    expect(requests).toHaveLength(count);
  });

  it('does not let a slower previous keyword overwrite the latest search, and opens detail cards', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (meReply(request)) return;
      pending.push(request);
    };
    const page = createPage();
    await page.onShow();
    page.onKeywordInput({ detail: { value: '旧关键词' } });
    const first = page.onSearchTap();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    page.onKeywordInput({ detail: { value: '新关键词' } });
    const second = page.onSearchTap();
    await vi.waitFor(() => expect(pending).toHaveLength(2));

    pending[1].success(searchPageOf([makeListing('new-1', '新结果')], null));
    await second;
    pending[0].success(searchPageOf([makeListing('old-1', '旧结果')], null));
    await first;

    expect(page.data.items.map((item) => item.title)).toEqual(['新结果']);
    expect(page.data.normalizedKeyword).toBe('新关键词');
    expect(page.data.history).toEqual(['新关键词', '旧关键词']);
    page.onCardTap({ currentTarget: { dataset: { id: 'new-1' } } });
    page.onGoHomeTap();
    expect(navigation).toEqual(['navigate:/pages/detail/index?id=new-1']);
    expect(switchTabs).toEqual(['/pages/home/index']);
  });

  it('resets all transient search state on account switch, keeps only the new user local history, and ignores late old-account results', async () => {
    const seller = {
      ...buyer,
      id: 'seller-2',
      nickname: '林同学',
      avatarKey: 'avatar_leaf',
    };
    storage.set(historyKey, JSON.stringify(['买家词', '线性代数']));
    storage.set('shuxiang.search.history.seller-2', JSON.stringify(['卖家词']));
    let activeUser: Record<string, unknown> = buyer;
    reply = (request) => {
      if (meReply(request, activeUser)) return;
      request.success(searchPageOf([makeListing('a1', '买家真实结果')], 'buyer-cursor'));
    };
    const page = createPage();
    await page.onShow();
    page.onKeywordInput({ detail: { value: '买家词' } });
    await page.onSearchTap();
    expect(page.data).toMatchObject({
      normalizedKeyword: '买家词',
      searched: true,
      items: [{ id: 'a1' }],
      hasMore: true,
      history: ['买家词', '线性代数'],
    });

    const oldAccountRequests: RequestOptions[] = [];
    reply = (request) => {
      if (meReply(request, activeUser)) return;
      oldAccountRequests.push(request);
    };
    page.onKeywordInput({ detail: { value: '旧账号慢请求' } });
    const staleSearch = page.onSearchTap();
    await vi.waitFor(() => expect(oldAccountRequests).toHaveLength(1));
    expect(page.data.loading).toBe(true);
    expect(storage.get(historyKey)).toBe(
      JSON.stringify(['旧账号慢请求', '买家词', '线性代数']),
    );

    activeUser = seller;
    await page.onShow();

    expect(page.data).toMatchObject({
      ownerId: 'seller-2',
      keyword: '',
      normalizedKeyword: '',
      items: [],
      loading: false,
      loadingMore: false,
      searched: false,
      empty: false,
      error: '',
      loadMoreError: '',
      nextCursor: null,
      hasMore: false,
      initialized: false,
      fieldError: '',
      loadToken: 0,
      history: ['卖家词'],
    });
    expect(storage.get(historyKey)).toBe(
      JSON.stringify(['旧账号慢请求', '买家词', '线性代数']),
    );
    expect(storage.get('shuxiang.search.history.seller-2')).toBe(JSON.stringify(['卖家词']));

    oldAccountRequests[0].success(searchPageOf([makeListing('old-leak', '不应出现的旧账号结果')], 'old-cursor'));
    await staleSearch;
    expect(page.data).toMatchObject({
      normalizedKeyword: '',
      items: [],
      loading: false,
      searched: false,
      empty: false,
      nextCursor: null,
      hasMore: false,
      history: ['卖家词'],
    });

    reply = (request) => {
      if (meReply(request, activeUser)) return;
      expect(request.url).toContain('q=%E5%8D%96%E5%AE%B6%E8%AF%8D');
      request.success(searchPageOf([makeListing('seller-hit', '卖家的真实结果')], null));
    };
    page.onKeywordInput({ detail: { value: '卖家词' } });
    await page.onSearchTap();
    expect(page.data).toMatchObject({
      ownerId: 'seller-2',
      keyword: '卖家词',
      normalizedKeyword: '卖家词',
      searched: true,
      empty: false,
      items: [{ id: 'seller-hit' }],
      history: ['卖家词'],
      loadToken: 1,
    });
  });

  it('ignores late search success after onHide or onUnload', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (meReply(request)) return;
      pending.push(request);
    };
    const hiddenPage = createPage();
    await hiddenPage.onShow();
    hiddenPage.onKeywordInput({ detail: { value: '线性代数' } });
    const hiddenSearch = hiddenPage.onSearchTap();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    hiddenPage.onHide();
    pending[0].success(searchPageOf([makeListing('hidden-late', '隐藏后的迟到结果')], null));
    await hiddenSearch;
    expect(hiddenPage.data).toMatchObject({
      items: [],
      searched: false,
      empty: false,
      nextCursor: null,
      loading: false,
    });

    const unloadedPage = createPage();
    await unloadedPage.onShow();
    unloadedPage.onKeywordInput({ detail: { value: '概率论' } });
    const unloadedSearch = unloadedPage.onSearchTap();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    unloadedPage.onUnload();
    pending[1].success(searchPageOf([makeListing('unloaded-late', '卸载后的迟到结果')], null));
    await unloadedSearch;
    expect(unloadedPage.data).toMatchObject({ items: [], searched: false, empty: false });
  });

  it('ignores old-generation success and failure after the same user gets a new token', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (meReply(request)) return;
      pending.push(request);
    };
    const page = createPage();
    await page.onShow();
    page.onKeywordInput({ detail: { value: '第一次搜索' } });
    const staleSuccess = page.onSearchTap();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    storage.set('shuxiang.session.token', 'buyer-token-next-generation');
    pending[0].success(searchPageOf([makeListing('old-generation', '旧代次结果')], null));
    await staleSuccess;
    expect(page.data).toMatchObject({ items: [], searched: false, empty: false });

    reply = (request) => {
      if (meReply(request)) return;
      pending.push(request);
    };
    page.onKeywordInput({ detail: { value: '第二次搜索' } });
    const staleFailure = page.onSearchTap();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    storage.set('shuxiang.session.token', 'buyer-token-third-generation');
    pending[1].success({
      statusCode: 503,
      data: { error: { code: 'SERVICE_UNAVAILABLE', message: '维护中', requestId: 'old-gen-rid' } },
    });
    await staleFailure;
    expect(page.data).toMatchObject({ items: [], searched: false, empty: false, error: '' });
    expect(storage.get('shuxiang.session.token')).toBe('buyer-token-third-generation');
  });

  it('still redirects to login when the active search token receives 401', async () => {
    reply = (request) => {
      if (meReply(request)) return;
      request.success({
        statusCode: 401,
        data: {
          error: { code: 'AUTH_INVALID_SESSION', message: '登录已失效', requestId: 'req-search-401' },
        },
      });
    };
    const page = createPage();
    await page.onShow();
    page.onKeywordInput({ detail: { value: '线性代数' } });

    await page.onSearchTap();

    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(navigation).toEqual(['reLaunch:/pages/index/index']);
  });
});
