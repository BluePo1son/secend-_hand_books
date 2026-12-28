import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../miniprogram/services/api';
import type { ListingFormErrors, ListingFormValues } from '../miniprogram/utils/validation';

interface EditData {
  listingId: string;
  loading: boolean;
  loadError: string;
  form: ListingFormValues;
  errors: ListingFormErrors;
  photos: { localPath: string; src: string; imageKey: string; status: string }[];
  counts: { title: number; conditionNote: number };
  isLowCondition: boolean;
  status: string;
  statusNotice: string;
  submitting: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  readOnly: boolean;
}

interface EditPageInstance {
  data: EditData;
  setData(patch: Record<string, unknown>): void;
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  loadListing(): Promise<void>;
  onRetryTap(): Promise<void>;
  onFieldInput(event: { currentTarget: { dataset: { field?: string } }; detail: { value: string } }): void;
  onAddPhotoTap(): Promise<void>;
  onRemovePhoto(event: { currentTarget: { dataset: { index?: number | string } } }): void;
  onRetryPhotoTap(event: { currentTarget: { dataset: { index?: number | string } } }): Promise<void>;
  onPreviewPhoto(event: { currentTarget: { dataset: { src?: string } } }): void;
  onSubmitTap(): Promise<void>;
  onBackTap(): void;
  onHide(): void;
}

type UploadOptions = {
  url: string;
  filePath: string;
  name: string;
  header: Record<string, string>;
  success(response: { statusCode: number; data: string }): void;
  fail(error?: unknown): void;
};

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: Record<string, unknown>;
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
const ownListing: Listing = {
  id: 'listing-edit-1',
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
  coverSource: 'SELLER',
  coverImageKey: '/uploads/listings/buyer-1/photo-1.jpg',
  imageKeys: ['/uploads/listings/buyer-1/photo-1.jpg'],
  seller: {
    id: buyer.id,
    nickname: buyer.nickname,
    avatarKey: buyer.avatarKey,
    verified: true,
    completedDeals: 0,
  },
};

let definition: Omit<EditPageInstance, 'data' | 'setData'> & { data: EditData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let backCount: number;
let navigation: string[];
let uploadRequests: UploadOptions[];
let uploadReply: (options: UploadOptions) => void;
let chooseQueue: string[][];

function createPage(): EditPageInstance {
  const page = Object.create(definition) as EditPageInstance;
  const form = { ...definition.data.form, imageKeys: [...definition.data.form.imageKeys] };
  page.data = {
    ...definition.data,
    form,
    photos: form.imageKeys.map((key) => ({
      localPath: key,
      src: `http://127.0.0.1:3000${key}`,
      imageKey: key,
      status: 'done',
    })),
    errors: {},
    counts: { ...definition.data.counts },
  };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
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
  uploadRequests = [];
  chooseQueue = [];
  uploadReply = (options) => {
    options.success({
      statusCode: 201,
      data: JSON.stringify({ data: { imageKey: '/uploads/listings/buyer-1/new-photo.jpg' } }),
    });
  };
  backCount = 0;
  reply = () => {
    throw new Error('Unexpected request');
  };
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => {
    definition = value;
  };
  (globalThis as Record<string, unknown>).getCurrentPages = () => [{}, {}];
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => {
      requests.push(options);
      reply(options);
    },
    uploadFile: (options: UploadOptions) => {
      uploadRequests.push(options);
      uploadReply(options);
    },
    chooseMedia: (options: { success(result: { tempFiles: { tempFilePath: string }[] }): void }) => {
      const paths = chooseQueue.shift() ?? [];
      options.success({ tempFiles: paths.map((tempFilePath) => ({ tempFilePath })) });
    },
    previewImage: vi.fn(),
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
    redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`),
    navigateBack: () => {
      backCount += 1;
    },
    pageScrollTo: vi.fn(),
    showToast: vi.fn(),
  };
  await import('../miniprogram/pages/listing-edit/index');
});

describe('edit listing page', () => {
  it('prefills integer-cent prices and PUTs the listing without an idempotency key', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        request.success({ statusCode: 200, data: { data: ownListing } });
      } else if (request.method === 'PUT') {
        expect(request.url).toBe('http://127.0.0.1:3000/api/v1/listings/listing-edit-1');
        expect(request.header).not.toHaveProperty('Idempotency-Key');
        expect(request.data).toMatchObject({
          title: ownListing.title,
          originalPriceCents: 6800,
          priceCents: 2650,
          conditionLevel: 'LIKE_NEW_90',
        });
        request.success({
          statusCode: 200,
          data: { data: { ...ownListing, priceCents: 2650 } },
        });
      } else {
        throw new Error(`Unexpected ${request.method}`);
      }
    };
    const page = createPage();
    page.onLoad({ id: 'listing-edit-1' });
    await page.onShow();

    expect(page.data).toMatchObject({
      loading: false,
      loadError: '',
      readOnly: false,
      status: 'ON_SALE',
    });
    expect(page.data.photos).toHaveLength(1);
    expect(page.data.form).toMatchObject({
      title: ownListing.title,
      originalPrice: '68.00',
      price: '28.00',
      conditionLevel: 'LIKE_NEW_90',
      imageKeys: ['/uploads/listings/buyer-1/photo-1.jpg'],
    });
    expect(page.data.statusNotice).toContain('仍保持在售');

    page.onFieldInput({
      currentTarget: { dataset: { field: 'price' } },
      detail: { value: '26.50' },
    });
    await page.onSubmitTap();

    expect(requests.filter((item) => item.method === 'PUT')).toHaveLength(1);
    expect(page.data).toMatchObject({ submitting: false, feedbackKind: 'success', status: 'ON_SALE' });
    expect(backCount).toBe(1);
  });

  it('keeps a voluntarily delisted listing delisted after edit and reminds the seller to relist separately', async () => {
    const delisted: Listing = { ...ownListing, status: 'DELISTED' };
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'GET') {
        request.success({ statusCode: 200, data: { data: delisted } });
      } else {
        expect(request.method).toBe('PUT');
        request.success({ statusCode: 200, data: { data: { ...delisted, title: request.data?.title } } });
      }
    };
    const page = createPage();
    page.onLoad({ id: delisted.id });
    await page.onShow();

    expect(page.data.status).toBe('DELISTED');
    expect(page.data.statusNotice).toContain('仍保持已下架');
    page.onFieldInput({
      currentTarget: { dataset: { field: 'title' } },
      detail: { value: '线性代数（第六版）' },
    });
    await page.onSubmitTap();
    expect(page.data).toMatchObject({ status: 'DELISTED', feedbackKind: 'success' });
  });

  it('refuses to render an edit form for terminal states or another seller’s listing', async () => {
    let current: Listing = { ...ownListing, status: 'SOLD' };
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success({ statusCode: 200, data: { data: current } });
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    await page.onShow();
    expect(page.data.loadError).toContain('不可编辑');
    await page.onSubmitTap();
    expect(requests.filter((item) => item.method === 'PUT')).toHaveLength(0);

    current = { ...ownListing, seller: { ...ownListing.seller, id: 'other-seller' } };
    await page.onRetryTap();
    expect(page.data.loadError).toContain('无权编辑');
  });

  it('refreshes server state and reports requestId when PUT conflicts with a changed listing status', async () => {
    let current: Listing = ownListing;
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'PUT') {
        current = { ...current, status: 'SOLD' };
        request.success({
          statusCode: 409,
          data: {
            error: {
              code: 'LISTING_NOT_EDITABLE',
              message: '当前状态的书目不可编辑',
              requestId: 'req-conflict',
            },
          },
        });
      } else {
        request.success({ statusCode: 200, data: { data: current } });
      }
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    await page.onShow();
    await page.onSubmitTap();

    expect(requests.filter((item) => item.method === 'GET' && item.url.includes('/listings/'))).toHaveLength(2);
    expect(page.data.feedback).toContain('不可编辑');
    expect(page.data.feedback).toContain('req-conflict');
    expect(page.data.loadError).toContain('不可编辑');
    expect(backCount).toBe(0);
  });

  it('does not navigate back for a late PUT success after the edit page was hidden or during save', async () => {
    const pendingPatches: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'PUT') {
        pendingPatches.push(request);
      } else {
        request.success({ statusCode: 200, data: { data: ownListing } });
      }
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    await page.onShow();

    const saving = page.onSubmitTap();
    expect(page.data.submitting).toBe(true);
    page.onBackTap();
    expect(backCount).toBe(0);

    // Simulate the user leaving via the native back gesture while PUT is in flight.
    page.onHide();
    pendingPatches[0].success({ statusCode: 200, data: { data: ownListing } });
    await saving;
    expect(backCount).toBe(0);
  });

  it('preserves unsaved edits across onHide -> onShow without reloading the listing', async () => {
    let listingGets = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      listingGets += 1;
      request.success({ statusCode: 200, data: { data: ownListing } });
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    await page.onShow();
    expect(listingGets).toBe(1);

    page.onFieldInput({
      currentTarget: { dataset: { field: 'title' } },
      detail: { value: '尚未保存的新书名' },
    });
    page.onFieldInput({
      currentTarget: { dataset: { field: 'price' } },
      detail: { value: '19.90' },
    });
    page.onHide();
    await page.onShow();

    expect(listingGets).toBe(1);
    expect(page.data.form).toMatchObject({
      title: '尚未保存的新书名',
      price: '19.90',
    });
    expect(page.data.loading).toBe(false);
  });

  it('ignores an older listing response that resolves after a newer load', async () => {
    const pendingGets: RequestOptions[] = [];
    reply = (request) => {
      if (serveMe()(request)) return;
      pendingGets.push(request);
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    const firstLoad = page.onShow();
    await vi.waitFor(() => expect(pendingGets).toHaveLength(1));
    const secondLoad = page.loadListing();
    await vi.waitFor(() => expect(pendingGets).toHaveLength(2));

    pendingGets[1].success({
      statusCode: 200,
      data: { data: { ...ownListing, title: '较新的服务端版本', priceCents: 2500 } },
    });
    await secondLoad;
    expect(page.data.form).toMatchObject({ title: '较新的服务端版本', price: '25.00' });

    pendingGets[0].success({
      statusCode: 200,
      data: { data: { ...ownListing, title: '过期的旧版本', priceCents: 2800 } },
    });
    await firstLoad;
    expect(page.data.form).toMatchObject({ title: '较新的服务端版本', price: '25.00' });
  });

  it('blocks saving when all real photos are removed', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success({ statusCode: 200, data: { data: ownListing } });
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    await page.onShow();
    page.onRemovePhoto({ currentTarget: { dataset: { index: 0 } } });
    await page.onSubmitTap();

    expect(requests.filter((item) => item.method === 'PUT')).toHaveLength(0);
    expect(page.data.errors.imageKeys).toContain('至少上传 1 张');
    expect(page.data.feedbackKind).toBe('error');
  });

  it('uploads a newly added photo and sends the updated imageKeys on save', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'PUT') {
        expect(request.data).toMatchObject({
          imageKeys: [
            '/uploads/listings/buyer-1/photo-1.jpg',
            '/uploads/listings/buyer-1/new-photo.jpg',
          ],
        });
        request.success({
          statusCode: 200,
          data: {
            data: {
              ...ownListing,
              imageKeys: [
                '/uploads/listings/buyer-1/photo-1.jpg',
                '/uploads/listings/buyer-1/new-photo.jpg',
              ],
            },
          },
        });
      } else {
        request.success({ statusCode: 200, data: { data: ownListing } });
      }
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    await page.onShow();

    chooseQueue.push(['/tmp/new-photo.jpg']);
    await page.onAddPhotoTap();
    expect(uploadRequests).toHaveLength(1);
    expect(page.data.photos.map((photo) => photo.imageKey)).toEqual([
      '/uploads/listings/buyer-1/photo-1.jpg',
      '/uploads/listings/buyer-1/new-photo.jpg',
    ]);

    await page.onSubmitTap();
    expect(requests.filter((item) => item.method === 'PUT')).toHaveLength(1);
    expect(backCount).toBe(1);
  });

  it('blocks save instead of silently dropping a failed new photo when existing photos remain', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'PUT') {
        request.success({ statusCode: 200, data: { data: ownListing } });
        return;
      }
      request.success({ statusCode: 200, data: { data: ownListing } });
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    await page.onShow();
    chooseQueue.push(['/tmp/bad-photo.jpg']);
    uploadReply = (options) => {
      options.success({
        statusCode: 422,
        data: JSON.stringify({
          error: { code: 'UNSUPPORTED_LISTING_IMAGE_TYPE', message: '图片格式不支持' },
        }),
      });
    };
    await page.onAddPhotoTap();
    expect(page.data.photos.map((photo) => photo.status)).toEqual(['done', 'failed']);

    await page.onSubmitTap();

    expect(requests.filter((item) => item.method === 'PUT')).toHaveLength(0);
    expect(backCount).toBe(0);
    expect(page.data.errors.imageKeys).toContain('失败');
    expect(page.data.errors.imageKeys).toContain('重试或删除');
    expect(page.data.feedback).toContain('重试或删除');
    expect(page.data.submitting).toBe(false);
  });

  it('routes to login instead of showing a generic photo error when the active session expires', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success({ statusCode: 200, data: { data: ownListing } });
    };
    const page = createPage();
    page.onLoad({ id: ownListing.id });
    await page.onShow();
    let pending: UploadOptions | null = null;
    uploadReply = (options) => {
      pending = options;
    };
    chooseQueue.push(['/tmp/expired-session.jpg']);

    const adding = page.onAddPhotoTap();
    await vi.waitFor(() => expect(pending).not.toBeNull());
    (pending as UploadOptions | null)?.success({
      statusCode: 401,
      data: JSON.stringify({ error: { code: 'AUTH_INVALID_SESSION', message: '登录状态已失效' } }),
    });
    await adding;

    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(navigation).toEqual(['reLaunch:/pages/index/index']);
    expect(page.data.photos[1].status).toBe('failed');
    expect(page.data.errors.imageKeys).toBe('');
  });
});
