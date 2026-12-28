import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../miniprogram/services/api';
import type { PublicUser } from '../miniprogram/services/api-client';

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
    images?: string[];
    cover?: string;
  } | null;
  isOwner: boolean;
  canEdit: boolean;
  canManage: boolean;
  showFutureActions: boolean;
  canBook: boolean;
  bookingNotice: string;
  readOnly: boolean;
  statusNotice: string;
  actionFeedback: string;
}

interface DetailPageInstance {
  data: DetailData;
  setData(patch: Record<string, unknown>): void;
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  onUnload(): void;
  onGalleryImageError(event: { currentTarget: { dataset: { index?: number | string } } }): void;
  loadDetail(): Promise<void>;
  onRetryTap(): Promise<void>;
  onManageEditTap(): void;
  onMyListingsTap(): void;
  onMessageTap(): Promise<void>;
  onBookingTap(): void;
  onBackHomeTap(): void;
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
const listing: Listing = {
  id: 'listing-uuid-1',
  category: 'TEXTBOOK',
  title: '高等数学（第七版）上册',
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

function serveMe(user: PublicUser = buyer) {
  return (request: RequestOptions) => {
    if (request.url.endsWith('/me')) {
      request.success({ statusCode: 200, data: { data: user } });
      return true;
    }
    return false;
  };
}

describe('listing detail page', () => {
  it('loads a real listing and exposes live message and booking actions for an eligible buyer', async () => {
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
      canBook: true,
      bookingNotice: '',
      readOnly: false,
    });
    expect(page.data.listing).toMatchObject({
      id: listing.id,
      title: listing.title,
      priceText: '¥28.00',
      statusLabel: '在售',
      completedDeals: 0,
    });

    page.onBookingTap();
    expect(navigation).toEqual(['navigate:/pages/booking/index?id=listing-uuid-1']);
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
      canBook: false,
      bookingNotice: '这是你发布的书目，不能预约自己的书。',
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

  it('removes failed gallery photos at runtime and exposes the platform cover when none remain', async () => {
    const sellerListing: Listing = {
      ...listing,
      coverSource: 'SELLER',
      coverImageKey: '/uploads/listings/seller-1/a.jpg',
      imageKeys: ['/uploads/listings/seller-1/a.jpg', '/uploads/listings/seller-1/b.jpg'],
    };
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success({ statusCode: 200, data: { data: sellerListing } });
    };
    const page = createPage();
    page.onLoad({ id: listing.id });
    await page.onShow();
    expect(page.data.listing?.images).toEqual([
      'http://127.0.0.1:3000/uploads/listings/seller-1/a.jpg',
      'http://127.0.0.1:3000/uploads/listings/seller-1/b.jpg',
    ]);

    page.onGalleryImageError({ currentTarget: { dataset: { index: 0 } } });
    expect(page.data.listing?.images).toEqual([
      'http://127.0.0.1:3000/uploads/listings/seller-1/b.jpg',
    ]);
    page.onGalleryImageError({ currentTarget: { dataset: { index: 0 } } });
    expect(page.data.listing?.images).toEqual([]);
    expect(page.data.listing?.cover).toBe('/assets/covers/real_gaoshu.jpg');
  });

  it('ignores a stale 401 after unload and account switch without clearing the new session', async () => {
    const pendingGets: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      pendingGets.push(request);
    };
    const page = createPage();
    page.onLoad({ id: listing.id });
    const showing = page.onShow();
    await vi.waitFor(() => expect(pendingGets).toHaveLength(1));

    page.onUnload();
    const { sessionState, setSessionUser } = await import('../miniprogram/state/session');
    const nextUser: PublicUser = { ...buyer, id: 'buyer-2', nickname: '新账号' };
    storage.set('shuxiang.session.token', 'buyer-two-token');
    setSessionUser(nextUser);
    pendingGets[0].success({
      statusCode: 401,
      data: { error: { code: 'AUTH_INVALID_SESSION', message: '旧会话已失效', requestId: 'req-old' } },
    });
    await showing;

    expect(storage.get('shuxiang.session.token')).toBe('buyer-two-token');
    expect(sessionState.user).toEqual(nextUser);
    expect(navigation).toEqual([]);
  });

  it('still clears the active session and routes to login when the current detail request gets 401', async () => {
    const pendingGets: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      pendingGets.push(request);
    };
    const page = createPage();
    page.onLoad({ id: listing.id });
    const showing = page.onShow();
    await vi.waitFor(() => expect(pendingGets).toHaveLength(1));

    pendingGets[0].success({
      statusCode: 401,
      data: { error: { code: 'AUTH_INVALID_SESSION', message: '登录状态已失效' } },
    });
    await showing;

    const { sessionState } = await import('../miniprogram/state/session');
    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(sessionState.user).toBeNull();
    expect(navigation).toEqual(['reLaunch:/pages/index/index']);
  });

  it('opens or reuses a real draft conversation for an eligible buyer and caches it for chat', async () => {
    const draftConversation = {
      id: 'draft-conversation-1',
      listingId: listing.id,
      buyerId: buyer.id,
      sellerId: listing.seller.id,
      isDraft: true,
      lastEntryId: null,
      lastEntryAt: null,
      lastEntryKind: null,
      lastEntryPreview: null,
      unreadCount: 0,
      listing: {
        id: listing.id,
        title: listing.title,
        priceCents: listing.priceCents,
        status: listing.status,
        category: listing.category,
        coverPlaceholder: listing.coverPlaceholder,
      },
      counterpart: {
        id: listing.seller.id,
        nickname: listing.seller.nickname,
        avatarKey: listing.seller.avatarKey,
      },
    };
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        request.success({ statusCode: 200, data: { data: listing } });
      } else {
        expect(request).toMatchObject({
          method: 'POST',
          url: 'http://127.0.0.1:3000/api/v1/listings/listing-uuid-1/conversations',
        });
        expect(request.header.Authorization).toBe('Bearer buyer-token');
        request.success({ statusCode: 200, data: { data: draftConversation } });
      }
    };
    const page = createPage();
    page.onLoad({ id: listing.id });
    await page.onShow();

    await page.onMessageTap();

    const { getRememberedConversation } = await import(
      '../miniprogram/state/conversation-cache'
    );
    expect(getRememberedConversation(buyer.id, draftConversation.id)).toEqual(draftConversation);
    expect(navigation).toEqual(['navigate:/pages/chat/index?id=draft-conversation-1']);
  });

  it('refreshes the detail and reports the backend code when opening a conversation is no longer allowed', async () => {
    let detailGets = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        detailGets += 1;
        request.success({
          statusCode: 200,
          data: { data: detailGets === 1 ? listing : { ...listing, status: 'DELISTED' } },
        });
      } else {
        request.success({
          statusCode: 409,
          data: {
            error: {
              code: 'LISTING_NOT_AVAILABLE',
              message: '书目已不在售',
              requestId: 'req-chat-open',
            },
          },
        });
      }
    };
    const page = createPage();
    page.onLoad({ id: listing.id });
    await page.onShow();

    await page.onMessageTap();

    expect(detailGets).toBe(2);
    expect(page.data).toMatchObject({ showFutureActions: false });
    expect(page.data.actionFeedback).toContain('书目已不在售');
    expect(page.data.actionFeedback).toContain('req-chat-open');
    expect(navigation).toEqual([]);
  });

  it('drops a late open-conversation response after the page unloaded or the account changed', async () => {
    const pendingPosts: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        request.success({ statusCode: 200, data: { data: listing } });
      } else {
        pendingPosts.push(request);
      }
    };
    const draftConversation = {
      id: 'late-draft-conversation',
      listingId: listing.id,
      buyerId: buyer.id,
      sellerId: listing.seller.id,
      isDraft: true,
      lastEntryId: null,
      lastEntryAt: null,
      lastEntryKind: null,
      lastEntryPreview: null,
      unreadCount: 0,
      listing: {
        id: listing.id,
        title: listing.title,
        priceCents: listing.priceCents,
        status: listing.status,
        category: listing.category,
        coverPlaceholder: listing.coverPlaceholder,
      },
      counterpart: {
        id: listing.seller.id,
        nickname: listing.seller.nickname,
        avatarKey: listing.seller.avatarKey,
      },
    };
    const { getRememberedConversation } = await import(
      '../miniprogram/state/conversation-cache'
    );

    const firstPage = createPage();
    firstPage.onLoad({ id: listing.id });
    await firstPage.onShow();
    const firstOpen = firstPage.onMessageTap();
    await vi.waitFor(() => expect(pendingPosts).toHaveLength(1));
    firstPage.onUnload();
    pendingPosts[0].success({ statusCode: 200, data: { data: draftConversation } });
    await firstOpen;
    expect(navigation).toEqual([]);
    expect(getRememberedConversation(buyer.id, draftConversation.id)).toBeNull();

    const secondPage = createPage();
    secondPage.onLoad({ id: listing.id });
    await secondPage.onShow();
    const secondOpen = secondPage.onMessageTap();
    await vi.waitFor(() => expect(pendingPosts).toHaveLength(2));
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser({
      ...buyer,
      id: 'another-buyer-id',
      nickname: '另一位同学',
    });
    pendingPosts[1].success({ statusCode: 200, data: { data: draftConversation } });
    await secondOpen;

    expect(navigation).toEqual([]);
    expect(getRememberedConversation(buyer.id, draftConversation.id)).toBeNull();
    expect(getRememberedConversation('another-buyer-id', draftConversation.id)).toBeNull();
  });
});
