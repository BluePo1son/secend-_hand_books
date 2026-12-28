import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing, ListingStatus } from '../miniprogram/services/api';

interface MyItem {
  id: string;
  title: string;
  status: string;
  statusLabel: string;
  canEdit: boolean;
  canDelist: boolean;
  canRelist: boolean;
  coverImage: string;
  cover: string;
}

interface MyListingsData {
  items: MyItem[];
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

interface MyListingsPageInstance {
  data: MyListingsData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onListingCoverError(event: { currentTarget: { dataset: { id?: string } } }): void;
  onEditTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onDelistTap(event: { currentTarget: { dataset: { id?: string } } }): Promise<void>;
  onRelistTap(event: { currentTarget: { dataset: { id?: string } } }): Promise<void>;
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
function makeListing(id: string, title: string, status: ListingStatus = 'ON_SALE'): Listing {
  return {
    id,
    category: 'TEXTBOOK',
    title,
    originalPriceCents: 6800,
    priceCents: 2800,
    conditionLevel: 'LIKE_NEW_90',
    conditionNote: '仅前两章有少量铅笔标注，无缺页，封面九成新。',
    status,
    firstPublishedAt: '2026-12-22T05:00:00.000Z',
    createdAt: '2026-12-22T06:00:00.000Z',
    updatedAt: '2026-12-22T06:00:00.000Z',
    coverPlaceholder: 'cover_textbook',
    seller: {
      id: buyer.id,
      nickname: buyer.nickname,
      avatarKey: buyer.avatarKey,
      verified: true,
      completedDeals: 0,
    },
  };
}

let definition: Omit<MyListingsPageInstance, 'data' | 'setData'> & { data: MyListingsData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigation: string[];
let switchTabs: string[];
let modals: ModalOptions[];

function createPage(): MyListingsPageInstance {
  const page = Object.create(definition) as MyListingsPageInstance;
  page.data = { ...definition.data, items: [] };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

function pageOf(items: Listing[], nextCursor: string | null = null) {
  return { statusCode: 200, data: { data: { items, nextCursor } } };
}

function serveMe(user: Record<string, unknown> = buyer) {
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
    showModal: (options: ModalOptions) => modals.push(options),
    showToast: vi.fn(),
  };
  await import('../miniprogram/pages/my-listings/index');
});

describe('my listings management page', () => {
  it('loads all of the seller’s real listings and derives actions from status and account writability', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      expect(request.url).toBe('http://127.0.0.1:3000/api/v1/me/listings?limit=20');
      request.success(
        pageOf([
          makeListing('a1', '在售书', 'ON_SALE'),
          makeListing('a2', '已下架书', 'DELISTED'),
          makeListing('a3', '已售出书', 'SOLD'),
          makeListing('a4', '移除记录', 'REMOVED'),
        ]),
      );
    };
    const page = createPage();
    await page.onShow();

    expect(page.data).toMatchObject({ loading: false, error: '', empty: false, readOnly: false });
    expect(page.data.items.map(({ id, status, canEdit, canDelist, canRelist }) => ({ id, status, canEdit, canDelist, canRelist }))).toEqual([
      { id: 'a1', status: 'ON_SALE', canEdit: true, canDelist: true, canRelist: false },
      { id: 'a2', status: 'DELISTED', canEdit: true, canDelist: false, canRelist: true },
      { id: 'a3', status: 'SOLD', canEdit: false, canDelist: false, canRelist: false },
      { id: 'a4', status: 'REMOVED', canEdit: false, canDelist: false, canRelist: false },
    ]);
  });

  it('switches a my-listings cover to the platform fallback when the seller photo fails at runtime', async () => {
    const sellerListing: Listing = {
      ...makeListing('a1', '高等数学（第七版）上册'),
      coverSource: 'SELLER',
      coverImageKey: '/uploads/listings/buyer-1/a.jpg',
      imageKeys: ['/uploads/listings/buyer-1/a.jpg'],
    };
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success(pageOf([sellerListing]));
    };
    const page = createPage();
    await page.onShow();
    expect(page.data.items[0]).toMatchObject({
      coverImage: 'http://127.0.0.1:3000/uploads/listings/buyer-1/a.jpg',
      cover: '/assets/covers/real_gaoshu.jpg',
    });

    page.onListingCoverError({ currentTarget: { dataset: { id: 'a1' } } });

    expect(page.data.items[0].coverImage).toBe('');
    expect(page.data.items[0].cover).toBe('/assets/covers/real_gaoshu.jpg');
  });

  it('turns off all write actions for a banned seller but still shows the read-only list', async () => {
    reply = (request) => {
      if (serveMe({ ...buyer, status: 'BANNED' })(request)) return;
      request.success(pageOf([makeListing('a1', '在售书', 'ON_SALE')]));
    };
    const page = createPage();
    await page.onShow();

    expect(page.data.readOnly).toBe(true);
    expect(page.data.items[0]).toMatchObject({ canEdit: false, canDelist: false, canRelist: false });
    await page.onDelistTap({ currentTarget: { dataset: { id: 'a1' } } });
    expect(modals).toHaveLength(0);
  });

  it('confirms before delisting, sends a body-less POST, and updates the row in place', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        request.success(pageOf([makeListing('a1', '在售书', 'ON_SALE')]));
      } else {
        expect(request).toMatchObject({
          method: 'POST',
          url: 'http://127.0.0.1:3000/api/v1/listings/a1/delist',
        });
        expect(request.data).toBeUndefined();
        request.success({ statusCode: 200, data: { data: makeListing('a1', '在售书', 'DELISTED') } });
      }
    };
    const page = createPage();
    await page.onShow();

    const cancelled = page.onDelistTap({ currentTarget: { dataset: { id: 'a1' } } });
    expect(modals[0].content).toContain('可稍后重新上架');
    modals[0].success({ confirm: false, cancel: true });
    await cancelled;
    expect(requests.filter((item) => item.method === 'POST')).toHaveLength(0);

    const confirmed = page.onDelistTap({ currentTarget: { dataset: { id: 'a1' } } });
    modals[1].success({ confirm: true, cancel: false });
    await confirmed;

    expect(requests.filter((item) => item.method === 'POST')).toHaveLength(1);
    expect(page.data.items[0]).toMatchObject({
      status: 'DELISTED',
      canEdit: true,
      canDelist: false,
      canRelist: true,
    });
    expect(page.data).toMatchObject({ actionId: null, feedbackKind: 'success' });
    expect(navigation).toEqual([]);
  });

  it('relists the same listing id and exposes edit/detail routes', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        request.success(pageOf([makeListing('a2', '已下架书', 'DELISTED')]));
      } else {
        expect(request.url).toBe('http://127.0.0.1:3000/api/v1/listings/a2/relist');
        request.success({ statusCode: 200, data: { data: makeListing('a2', '已下架书', 'ON_SALE') } });
      }
    };
    const page = createPage();
    await page.onShow();

    await page.onRelistTap({ currentTarget: { dataset: { id: 'a2' } } });
    expect(page.data.items[0]).toMatchObject({ id: 'a2', status: 'ON_SALE', canDelist: true, canRelist: false });
    expect(page.data.feedbackKind).toBe('success');

    const edit = page.data.items[0];
    expect(edit.canEdit).toBe(true);
    page.onCardTap({ currentTarget: { dataset: { id: 'a2' } } });
    page.onEditTap({ currentTarget: { dataset: { id: 'a2' } } });
    expect(navigation).toEqual([
      'navigate:/pages/detail/index?id=a2',
      'navigate:/pages/listing-edit/index?id=a2',
    ]);
  });

  it('refreshes the list on a stale-state conflict and reports the server requestId', async () => {
    let gets = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        gets += 1;
        request.success(
          pageOf([
            gets === 1 ? makeListing('a1', '在售书', 'ON_SALE') : makeListing('a1', '在售书', 'SOLD'),
          ]),
        );
      } else {
        request.success({
          statusCode: 409,
          data: {
            error: {
              code: 'INVALID_STATE_TRANSITION',
              message: '当前状态不允许此操作',
              requestId: 'req-state',
            },
          },
        });
      }
    };
    const page = createPage();
    await page.onShow();
    const pending = page.onDelistTap({ currentTarget: { dataset: { id: 'a1' } } });
    modals[0].success({ confirm: true, cancel: false });
    await pending;

    expect(gets).toBe(2);
    expect(page.data.items[0]).toMatchObject({ status: 'SOLD', canEdit: false, canDelist: false });
    expect(page.data.feedback).toContain('书目状态已更新');
    expect(page.data.feedback).toContain('req-state');
    expect(page.data.actionId).toBeNull();
  });

  it('appends paginated rows without duplicates and distinguishes loading failure from empty', async () => {
    let mode: 'pages' | 'error' | 'empty' = 'pages';
    let gets = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        gets += 1;
        if (mode === 'error') {
          request.success({
            statusCode: 503,
            data: { error: { code: 'SERVICE_UNAVAILABLE', message: '维护中', requestId: 'rid-list' } },
          });
        } else if (mode === 'empty') {
          request.success(pageOf([], null));
        } else if (!request.url.includes('cursor=')) {
          request.success(pageOf([makeListing('a1', '甲'), makeListing('a2', '乙')], 'next+/=='));
        } else {
          expect(request.url).toBe(
            'http://127.0.0.1:3000/api/v1/me/listings?cursor=next%2B%2F%3D%3D&limit=20',
          );
          request.success(pageOf([makeListing('a2', '乙'), makeListing('a3', '丙')], null));
        }
      }
    };
    const page = createPage();
    await page.onShow();
    await page.onReachBottom();
    expect(page.data.items.map((item) => item.id)).toEqual(['a1', 'a2', 'a3']);
    expect(page.data).toMatchObject({ hasMore: false, nextCursor: null, loadingMore: false });

    mode = 'error';
    await page.onRetryTap();
    expect(page.data.error).toContain('服务暂时不可用');
    expect(page.data.error).toContain('rid-list');
    expect(page.data.empty).toBe(false);

    mode = 'empty';
    await page.onRetryTap();
    expect(page.data).toMatchObject({ empty: true, error: '', items: [] });
    expect(gets).toBe(4);
  });
});
