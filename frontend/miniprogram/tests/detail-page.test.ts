import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../miniprogram/services/api';

interface DetailData {
  listingId: string;
  loading: boolean;
  error: string;
  listing: {
    id: string;
    title: string;
    priceText: string;
    statusLabel: string;
    completedDeals: number;
  } | null;
  isOwner: boolean;
  canEdit: boolean;
  canManage: boolean;
  showFutureActions: boolean;
  readOnly: boolean;
  statusNotice: string;
}

interface DetailPageInstance {
  data: DetailData;
  setData(patch: Record<string, unknown>): void;
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  loadDetail(): Promise<void>;
  onRetryTap(): Promise<void>;
  onManageEditTap(): void;
  onMyListingsTap(): void;
  onFutureActionTap(event: { currentTarget: { dataset: { feature?: string } } }): void;
  onBackHomeTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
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
const listing: Listing = {
  id: 'listing-uuid-1',
  category: 'TEXTBOOK',
  title: '高等数学（第七版）上册',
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

let pageDefinition: Omit<DetailPageInstance, 'data' | 'setData'> & { data: DetailData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigation: string[];
let switchTabs: string[];

function createPage(): DetailPageInstance {
  const page = Object.create(pageDefinition) as DetailPageInstance;
  page.data = { ...pageDefinition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'buyer-token');
  requests = [];
  navigation = [];
  switchTabs = [];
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
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
    redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`),
    switchTab: ({ url }: { url: string }) => switchTabs.push(url),
  };
  await import('../miniprogram/pages/detail/index');
});

function serveMe(user: Record<string, unknown> = buyer) {
  return (request: RequestOptions) => {
    if (request.url.endsWith('/me')) {
      request.success({ statusCode: 200, data: { data: user } });
      return true;
    }
    return false;
  };
}

describe('listing detail page', () => {
  it('loads a real listing and shows labelled M3/M4 placeholders instead of fake buyer actions', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      expect(request.url).toBe('http://127.0.0.1:3000/api/v1/listings/listing-uuid-1');
      request.success({ statusCode: 200, data: { data: listing } });
    };
    const page = createPage();
    page.onLoad({ id: 'listing-uuid-1' });

    await page.onShow();

    expect(page.data).toMatchObject({
      loading: false,
      error: '',
      isOwner: false,
      canEdit: false,
      canManage: false,
      showFutureActions: true,
      readOnly: false,
    });
    expect(page.data.listing).toMatchObject({
      id: listing.id,
      title: listing.title,
      priceText: '¥28.00',
      statusLabel: '在售',
      completedDeals: 0,
    });

    page.onFutureActionTap({ currentTarget: { dataset: { feature: 'booking' } } });
    expect(navigation).toEqual(['navigate:/pages/placeholder/index?feature=booking']);
  });

  it('shows management entry points on the seller’s own listing', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success({
        statusCode: 200,
        data: { data: { ...listing, seller: { ...listing.seller, id: buyer.id } } },
      });
    };
    const page = createPage();
    page.onLoad({ id: 'id with/slash' });

    await page.onShow();

    expect(page.data).toMatchObject({
      isOwner: true,
      canEdit: true,
      canManage: true,
      showFutureActions: false,
    });
    page.onManageEditTap();
    page.onMyListingsTap();
    expect(navigation).toEqual([
      'navigate:/pages/listing-edit/index?id=id%20with%2Fslash',
      'navigate:/pages/my-listings/index',
    ]);
  });

  it('disables all actions for a banned reader while still showing real detail', async () => {
    reply = (request) => {
      if (serveMe({ ...buyer, status: 'BANNED', nickname: '只读同学' })(request)) return;
      request.success({ statusCode: 200, data: { data: listing } });
    };
    const page = createPage();
    page.onLoad({ id: 'listing-uuid-1' });

    await page.onShow();

    expect(page.data).toMatchObject({
      readOnly: true,
      showFutureActions: false,
      canEdit: false,
      canManage: false,
    });
    expect(page.data.listing?.title).toBe(listing.title);
  });

  it('keeps DELISTED editable by its owner but makes terminal states read-only', async () => {
    let current: Listing = {
      ...listing,
      status: 'DELISTED',
      seller: { ...listing.seller, id: buyer.id },
    };
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success({ statusCode: 200, data: { data: current } });
    };
    const page = createPage();
    page.onLoad({ id: listing.id });
    await page.onShow();
    expect(page.data).toMatchObject({ canEdit: true, statusNotice: '当前书目状态：已下架（主动下架）' });

    current = { ...current, status: 'SOLD' };
    await page.onRetryTap();
    expect(page.data).toMatchObject({ canEdit: false, statusNotice: '当前书目状态：已售出' });
  });

  it('distinguishes a missing listing error and supports retry', async () => {
    let failed = false;
    reply = (request) => {
      if (serveMe()(request)) return;
      if (!failed) {
        failed = true;
        request.success({
          statusCode: 404,
          data: {
            error: { code: 'LISTING_NOT_FOUND', message: '不存在', requestId: 'req-detail' },
          },
        });
      } else {
        request.success({ statusCode: 200, data: { data: listing } });
      }
    };
    const page = createPage();
    page.onLoad({ id: 'missing-id' });
    await page.onShow();

    expect(page.data).toMatchObject({ loading: false, listing: null });
    expect(page.data.error).toContain('书目不存在');
    expect(page.data.error).toContain('req-detail');

    await page.onRetryTap();
    expect(page.data.error).toBe('');
    expect(page.data.listing?.title).toBe(listing.title);
  });

  it('ignores an expired detail response that resolves after a newer request', async () => {
    const pendingGets: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      pendingGets.push(request);
    };
    const page = createPage();
    page.onLoad({ id: listing.id });
    const firstLoad = page.onShow();
    await vi.waitFor(() => expect(pendingGets).toHaveLength(1));
    const secondLoad = page.loadDetail();
    await vi.waitFor(() => expect(pendingGets).toHaveLength(2));

    pendingGets[1].success({
      statusCode: 200,
      data: { data: { ...listing, title: '最新的服务端书名', priceCents: 2500 } },
    });
    await secondLoad;
    expect(page.data.listing).toMatchObject({ title: '最新的服务端书名', priceText: '¥25.00' });

    pendingGets[0].success({
      statusCode: 200,
      data: { data: { ...listing, title: '过期的旧书名', priceCents: 2800 } },
    });
    await firstLoad;
    expect(page.data.listing).toMatchObject({ title: '最新的服务端书名', priceText: '¥25.00' });
  });
});
