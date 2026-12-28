import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../miniprogram/services/api';
import {
  EMPTY_LISTING_FORM,
  type ListingFormErrors,
  type ListingFormValues,
} from '../miniprogram/utils/validation';
import { publishIntentStorageKey } from '../miniprogram/services/idempotency';

interface PublishPhoto {
  localPath: string;
  src: string;
  imageKey: string;
  status: 'uploading' | 'done' | 'failed';
}

interface PublishData {
  form: ListingFormValues;
  photos: PublishPhoto[];
  errors: ListingFormErrors;
  counts: { title: number; conditionNote: number };
  isLowCondition: boolean;
  submitting: boolean;
  uncertain: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  readOnly: boolean;
  initialized: boolean;
}

interface PublishPageInstance {
  data: PublishData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onFieldInput(event: { currentTarget: { dataset: { field?: string } }; detail: { value: string } }): void;
  onCategorySelect(event: { currentTarget: { dataset: { category?: string } } }): void;
  onConditionSelect(event: { currentTarget: { dataset: { level?: string } } }): void;
  onAddPhotoTap(): Promise<void>;
  onRemovePhoto(event: { currentTarget: { dataset: { index?: number | string } } }): void;
  onRetryPhotoTap(event: { currentTarget: { dataset: { index?: number | string } } }): Promise<void>;
  onPreviewPhoto(event: { currentTarget: { dataset: { src?: string } } }): void;
  onSubmitTap(): Promise<void>;
  onDiscardPendingTap(): void;
  onMyListingsTap(): void;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: Record<string, unknown>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

type UploadOptions = {
  url: string;
  filePath: string;
  name: string;
  header: Record<string, string>;
  success(response: { statusCode: number; data: string }): void;
  fail(error?: unknown): void;
};

const buyer = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};
const PHOTO_KEY = '/uploads/listings/buyer-1/photo-1.jpg';
const validForm: ListingFormValues = {
  category: 'TEXTBOOK',
  title: '高等数学（第七版）上册',
  originalPrice: '68.00',
  price: '28.00',
  conditionLevel: 'LIKE_NEW_90',
  conditionNote: '仅前两章有少量铅笔标注，无缺页，封面九成新。',
  imageKeys: [PHOTO_KEY],
};
const createdListing: Listing = {
  id: 'created-uuid-1',
  category: 'TEXTBOOK',
  title: validForm.title,
  originalPriceCents: 6800,
  priceCents: 2800,
  conditionLevel: 'LIKE_NEW_90',
  conditionNote: validForm.conditionNote,
  status: 'ON_SALE',
  firstPublishedAt: '2026-12-22T07:00:00.000Z',
  createdAt: '2026-12-22T07:00:00.000Z',
  updatedAt: '2026-12-22T07:00:00.000Z',
  coverPlaceholder: 'cover_textbook',
  coverSource: 'SELLER',
  coverImageKey: PHOTO_KEY,
  imageKeys: [PHOTO_KEY],
  seller: {
    id: buyer.id,
    nickname: buyer.nickname,
    avatarKey: buyer.avatarKey,
    verified: true,
    completedDeals: 0,
  },
};

let definition: Omit<PublishPageInstance, 'data' | 'setData'> & { data: PublishData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigation: string[];
let switchTabs: string[];
let scrollCalls: unknown[];
let uploadRequests: UploadOptions[];
let uploadReply: (options: UploadOptions) => void;
let chooseQueue: string[][];
let previewCalls: unknown[];

function photosFromKeys(keys: readonly string[]): PublishPhoto[] {
  return keys.map((key) => ({
    localPath: key,
    src: `http://127.0.0.1:3000${key}`,
    imageKey: key,
    status: 'done' as const,
  }));
}

function createPage(form: ListingFormValues = { ...validForm }): PublishPageInstance {
  const page = Object.create(definition) as PublishPageInstance;
  page.data = {
    ...definition.data,
    form: { ...form, imageKeys: [...form.imageKeys] },
    photos: photosFromKeys(form.imageKeys),
    errors: {},
    counts: { ...definition.data.counts },
  };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

function postRequests(): RequestOptions[] {
  return requests.filter((item) => item.method === 'POST' && item.url.endsWith('/listings'));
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
  uploadRequests = [];
  navigation = [];
  switchTabs = [];
  scrollCalls = [];
  previewCalls = [];
  chooseQueue = [];
  reply = () => {
    throw new Error('Unexpected request');
  };
  uploadReply = (options) => {
    options.success({
      statusCode: 201,
      data: JSON.stringify({ data: { imageKey: '/uploads/listings/buyer-1/uploaded.jpg' } }),
    });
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
    uploadFile: (options: UploadOptions) => {
      uploadRequests.push(options);
      uploadReply(options);
    },
    chooseMedia: (options: { success(result: { tempFiles: { tempFilePath: string }[] }): void }) => {
      const paths = chooseQueue.shift() ?? [];
      options.success({ tempFiles: paths.map((tempFilePath) => ({ tempFilePath })) });
    },
    previewImage: (options: unknown) => previewCalls.push(options),
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
    redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`),
    switchTab: ({ url }: { url: string }) => switchTabs.push(url),
    pageScrollTo: (options: unknown) => scrollCalls.push(options),
    showToast: vi.fn(),
  };
  await import('../miniprogram/pages/publish/index');
});

describe('publish listing page', () => {
  it('guards the page, applies an optional category preset from an empty category, and blocks banned writes', async () => {
    const ui = await import('../miniprogram/state/ui');
    ui.setPublishPreset('EXAM_PREP');
    reply = serveMe();
    const page = createPage({ ...validForm, category: '' });

    await page.onShow();

    expect(page.data).toMatchObject({ readOnly: false, isLowCondition: false });
    expect(page.data.form.category).toBe('EXAM_PREP');
    expect(page.data.photos).toHaveLength(1);
    expect(ui.consumePublishPreset()).toBeNull();

    reply = serveMe({ ...buyer, status: 'BANNED' });
    const banned = createPage();
    await banned.onShow();
    expect(banned.data.readOnly).toBe(true);
    await banned.onSubmitTap();
    expect(postRequests()).toHaveLength(0);
  });

  it('updates form fields and low-condition warning from user input', () => {
    const page = createPage({ ...validForm, category: '', conditionLevel: '' });
    page.onCategorySelect({ currentTarget: { dataset: { category: 'REFERENCE' } } });
    page.onConditionSelect({ currentTarget: { dataset: { level: 'FAIR_60_OR_BELOW' } } });
    page.onFieldInput({
      currentTarget: { dataset: { field: 'conditionNote' } },
      detail: { value: '有缺页和较多笔记，封面磨损明显。' },
    });

    expect(page.data.form).toMatchObject({
      category: 'REFERENCE',
      conditionLevel: 'FAIR_60_OR_BELOW',
      conditionNote: '有缺页和较多笔记，封面磨损明显。',
      imageKeys: [PHOTO_KEY],
    });
    expect(page.data.counts.conditionNote).toBeGreaterThan(10);
    expect(page.data.isLowCondition).toBe(true);
  });

  it('rejects invalid input locally including missing photos, marks fields and scrolls to the first error', async () => {
    const page = createPage({
      category: '',
      title: ' ',
      originalPrice: '12.345',
      price: '100',
      conditionLevel: '',
      conditionNote: '太短',
      imageKeys: [],
    });

    await page.onSubmitTap();

    expect(requests).toHaveLength(0);
    expect(page.data.submitting).toBe(false);
    expect(Object.keys(page.data.errors).sort()).toEqual(
      [
        'category',
        'conditionLevel',
        'conditionNote',
        'imageKeys',
        'originalPrice',
        'title',
      ].sort(),
    );
    expect(page.data.errors.imageKeys).toContain('至少上传 1 张');
    expect(scrollCalls).toEqual([{ selector: '#field-category', duration: 200 }]);
  });

  it('requires at least one seller photo before posting', async () => {
    const page = createPage({ ...validForm, imageKeys: [] });
    reply = serveMe();
    await page.onShow();
    await page.onSubmitTap();

    expect(postRequests()).toHaveLength(0);
    expect(page.data.errors.imageKeys).toBeTruthy();
    expect(page.data.feedbackKind).toBe('error');
  });

  it('uploads chosen photos to the listing image endpoint and posts their imageKeys', async () => {
    const page = createPage({ ...validForm, imageKeys: [] });
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'POST' && request.url.endsWith('/listings')) {
        request.success({ statusCode: 201, data: { data: createdListing } });
        return;
      }
      throw new Error(`Unexpected ${request.url}`);
    };
    chooseQueue.push(['/tmp/photo-a.jpg', '/tmp/photo-b.jpg']);
    uploadReply = (options) => {
      const key = options.filePath.includes('photo-a')
        ? '/uploads/listings/buyer-1/photo-a.jpg'
        : '/uploads/listings/buyer-1/photo-b.jpg';
      options.success({ statusCode: 201, data: JSON.stringify({ data: { imageKey: key } }) });
    };

    await page.onShow();
    await page.onAddPhotoTap();

    expect(uploadRequests).toHaveLength(2);
    expect(uploadRequests[0]).toMatchObject({
      url: 'http://127.0.0.1:3000/api/v1/listings/images',
      name: 'file',
      header: { Authorization: 'Bearer buyer-token' },
    });
    expect(page.data.photos.map((photo) => photo.status)).toEqual(['done', 'done']);
    expect(page.data.form.imageKeys).toEqual([
      '/uploads/listings/buyer-1/photo-a.jpg',
      '/uploads/listings/buyer-1/photo-b.jpg',
    ]);

    await page.onSubmitTap();
    expect(postRequests()).toHaveLength(1);
    expect(postRequests()[0].data).toMatchObject({
      imageKeys: [
        '/uploads/listings/buyer-1/photo-a.jpg',
        '/uploads/listings/buyer-1/photo-b.jpg',
      ],
    });
  });

  it('surfaces failed uploads with inline retry and blocks submit while photos are uploading', async () => {
    const page = createPage({ ...validForm, imageKeys: [] });
    reply = serveMe();
    chooseQueue.push(['/tmp/retry.jpg']);
    let attempts = 0;
    let pending: UploadOptions | null = null;
    uploadReply = (options) => {
      attempts += 1;
      if (attempts === 1) {
        options.success({
          statusCode: 422,
          data: JSON.stringify({
            error: { code: 'UNSUPPORTED_LISTING_IMAGE_TYPE', message: '图片格式不支持', requestId: 'req-img' },
          }),
        });
        return;
      }
      if (attempts === 2) {
        pending = options;
        return;
      }
      options.success({
        statusCode: 201,
        data: JSON.stringify({ data: { imageKey: '/uploads/listings/buyer-1/retry.jpg' } }),
      });
    };

    await page.onShow();
    await page.onAddPhotoTap();
    expect(page.data.photos[0].status).toBe('failed');
    expect(page.data.form.imageKeys).toEqual([]);
    expect(page.data.errors.imageKeys).toContain('req-img');

    const retry = page.onRetryPhotoTap({ currentTarget: { dataset: { index: 0 } } });
    expect(page.data.photos[0].status).toBe('uploading');
    await page.onSubmitTap();
    expect(postRequests()).toHaveLength(0);
    expect(page.data.errors.imageKeys).toContain('上传');

    (pending as UploadOptions | null)?.success({
      statusCode: 201,
      data: JSON.stringify({ data: { imageKey: '/uploads/listings/buyer-1/retry.jpg' } }),
    });
    await retry;
    expect(page.data.photos[0].status).toBe('done');
    expect(page.data.form.imageKeys).toEqual(['/uploads/listings/buyer-1/retry.jpg']);
  });

  it('blocks publish instead of silently dropping a failed photo when another photo succeeded', async () => {
    const page = createPage({ ...validForm, imageKeys: [] });
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'POST') {
        request.success({ statusCode: 201, data: { data: createdListing } });
        return;
      }
      throw new Error(`Unexpected ${request.method} ${request.url}`);
    };
    chooseQueue.push(['/tmp/good.jpg', '/tmp/bad.jpg']);
    uploadReply = (options) => {
      if (options.filePath.includes('bad')) {
        options.success({
          statusCode: 422,
          data: JSON.stringify({
            error: { code: 'UNSUPPORTED_LISTING_IMAGE_TYPE', message: '图片格式不支持' },
          }),
        });
        return;
      }
      options.success({
        statusCode: 201,
        data: JSON.stringify({ data: { imageKey: '/uploads/listings/buyer-1/good.jpg' } }),
      });
    };

    await page.onShow();
    await page.onAddPhotoTap();
    expect(page.data.photos.map((photo) => photo.status)).toEqual(['done', 'failed']);

    await page.onSubmitTap();

    expect(postRequests()).toHaveLength(0);
    expect(navigation).toEqual([]);
    expect(page.data.errors.imageKeys).toContain('失败');
    expect(page.data.errors.imageKeys).toContain('重试或删除');
    expect(page.data.feedback).toContain('重试或删除');
    expect(page.data.submitting).toBe(false);
  });

  it('routes to login instead of leaving a generic upload error when the active session expires', async () => {
    const page = createPage({ ...validForm, imageKeys: [] });
    reply = serveMe();
    let pending: UploadOptions | null = null;
    uploadReply = (options) => {
      pending = options;
    };
    chooseQueue.push(['/tmp/expired-session.jpg']);
    await page.onShow();

    const adding = page.onAddPhotoTap();
    await vi.waitFor(() => expect(pending).not.toBeNull());
    (pending as UploadOptions | null)?.success({
      statusCode: 401,
      data: JSON.stringify({ error: { code: 'AUTH_INVALID_SESSION', message: '登录状态已失效' } }),
    });
    await adding;

    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(navigation).toEqual(['reLaunch:/pages/index/index']);
    expect(page.data.photos[0].status).toBe('failed');
    expect(page.data.errors.imageKeys).toBe('');
  });

  it('removes a photo and updates the cover keys', () => {
    const page = createPage({
      ...validForm,
      imageKeys: ['/uploads/listings/buyer-1/a.jpg', '/uploads/listings/buyer-1/b.jpg'],
    });
    page.onRemovePhoto({ currentTarget: { dataset: { index: 0 } } });
    expect(page.data.photos).toHaveLength(1);
    expect(page.data.form.imageKeys).toEqual(['/uploads/listings/buyer-1/b.jpg']);
    page.onRemovePhoto({ currentTarget: { dataset: { index: 9 } } });
    expect(page.data.photos).toHaveLength(1);
  });

  it('publishes once with an RFC4122 UUID header and no key in the body, then opens detail', async () => {
    const page = createPage();
    reply = (request) => {
      if (serveMe()(request)) return;
      if (request.method === 'POST' && request.url.endsWith('/listings')) {
        // Keep the first response pending to prove double taps send one request.
        setTimeout(() =>
          request.success({ statusCode: 201, data: { data: createdListing } }),
        );
        return;
      }
      throw new Error(`Unexpected ${request.url}`);
    };

    await page.onShow();
    const first = page.onSubmitTap();
    expect(page.data.submitting).toBe(true);
    await page.onSubmitTap();
    await first;

    expect(postRequests()).toHaveLength(1);
    const posted = postRequests()[0];
    expect(posted.header['Idempotency-Key']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(posted.data).toEqual({
      category: 'TEXTBOOK',
      title: validForm.title,
      originalPriceCents: 6800,
      priceCents: 2800,
      conditionLevel: 'LIKE_NEW_90',
      conditionNote: validForm.conditionNote,
      imageKeys: [PHOTO_KEY],
    });
    expect(posted.data).not.toHaveProperty('Idempotency-Key');
    expect(page.data).toMatchObject({ submitting: false, uncertain: false, feedbackKind: 'success' });
    expect(page.data.form.title).toBe('');
    expect(page.data.photos).toEqual([]);
    expect(navigation).toEqual(['navigate:/pages/detail/index?id=created-uuid-1']);
  });

  it('maps LISTING_IMAGE_INVALID to the photo field without clearing the draft', async () => {
    reply = (request) => {
      if (serveMe()(request)) return;
      request.success({
        statusCode: 422,
        data: {
          error: {
            code: 'LISTING_IMAGE_INVALID',
            message: '实拍图无效',
            requestId: 'req-img-invalid',
          },
        },
      });
    };
    const page = createPage();
    await page.onShow();
    await page.onSubmitTap();

    expect(page.data.errors.imageKeys).toContain('重新上传');
    expect(page.data.feedbackKind).toBe('error');
    expect(page.data.form.imageKeys).toEqual([PHOTO_KEY]);
  });

  it('reuses the same key only for an unknown result and allocates a new key for the next publish intent', async () => {
    const keys: string[] = [];
    let attempt = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      attempt += 1;
      keys.push(request.header['Idempotency-Key']);
      if (attempt === 1) {
        request.fail({ errMsg: 'request:fail timeout' });
      } else {
        request.success({ statusCode: 201, data: { data: createdListing } });
      }
    };
    const page = createPage();

    await page.onShow();
    await page.onSubmitTap();
    expect(page.data).toMatchObject({ uncertain: true, submitting: false, feedbackKind: 'error' });
    expect(page.data.form.title).toBe(validForm.title);

    await page.onSubmitTap();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(page.data.uncertain).toBe(false);

    const next = createPage();
    await next.onShow();
    await next.onSubmitTap();
    expect(keys).toHaveLength(3);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('blocks changed content from silently reusing an unresolved key and allows an explicit new intent', async () => {
    const keys: string[] = [];
    let failFirst = true;
    reply = (request) => {
      if (serveMe()(request)) return;
      keys.push(request.header['Idempotency-Key']);
      if (failFirst) {
        failFirst = false;
        request.fail();
      } else {
        request.success({ statusCode: 201, data: { data: createdListing } });
      }
    };
    const page = createPage();
    await page.onShow();
    await page.onSubmitTap();
    expect(page.data.uncertain).toBe(true);

    page.onFieldInput({
      currentTarget: { dataset: { field: 'title' } },
      detail: { value: '线性代数（第六版）' },
    });
    await page.onSubmitTap();
    expect(keys).toHaveLength(1);
    expect(page.data.feedback).toContain('核对');

    page.onDiscardPendingTap();
    expect(page.data.uncertain).toBe(false);
    await page.onSubmitTap();
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('maps definite 422 errors by code, clears the pending key, and preserves the input', async () => {
    const keys: string[] = [];
    let failFirst = true;
    reply = (request) => {
      if (serveMe()(request)) return;
      keys.push(request.header['Idempotency-Key']);
      if (failFirst) {
        failFirst = false;
        request.success({
          statusCode: 422,
          data: {
            error: {
              code: 'PRICE_EXCEEDS_ORIGINAL',
              message: '二手价不能高于原价',
              requestId: 'req-price',
            },
          },
        });
      } else {
        request.success({ statusCode: 201, data: { data: createdListing } });
      }
    };
    const page = createPage();
    await page.onShow();
    await page.onSubmitTap();

    expect(page.data).toMatchObject({ uncertain: false, submitting: false, feedbackKind: 'error' });
    expect(page.data.errors.price).toBe('二手价不能高于原价');
    expect(page.data.feedback).toContain('req-price');
    expect(page.data.form.title).toBe(validForm.title);

    page.onFieldInput({
      currentTarget: { dataset: { field: 'price' } },
      detail: { value: '28.00' },
    });
    await page.onSubmitTap();
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('does not discard the pending key while a retry request is still in flight', async () => {
    const keys: string[] = [];
    let inFlight: RequestOptions | null = null;
    let postCount = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      postCount += 1;
      keys.push(request.header['Idempotency-Key']);
      if (postCount === 1) {
        request.fail({ errMsg: 'request:fail timeout' });
      } else if (postCount === 2) {
        inFlight = request;
      } else {
        request.success({ statusCode: 201, data: { data: createdListing } });
      }
    };
    const page = createPage();
    await page.onShow();
    await page.onSubmitTap();
    expect(page.data.uncertain).toBe(true);

    const retry = page.onSubmitTap();
    expect(page.data.submitting).toBe(true);
    expect(inFlight).not.toBeNull();
    page.onDiscardPendingTap();

    // The pending request still owns the key until its outcome is known.
    expect(page.data.uncertain).toBe(true);
    (inFlight as RequestOptions | null)?.fail({ errMsg: 'request:fail timeout' });
    await retry;
    expect(page.data).toMatchObject({ submitting: false, uncertain: true });

    page.onDiscardPendingTap();
    expect(page.data.uncertain).toBe(false);
    await page.onSubmitTap();
    expect(keys).toHaveLength(3);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('restores a persisted pending intent after reopening the page and retries with the same key', async () => {
    const postedKeys: string[] = [];
    let firstPagePost = true;
    reply = (request) => {
      if (serveMe()(request)) return;
      postedKeys.push(request.header['Idempotency-Key']);
      if (firstPagePost) {
        firstPagePost = false;
        request.fail({ errMsg: 'request:fail timeout' });
      } else {
        request.success({ statusCode: 201, data: { data: createdListing } });
      }
    };
    const firstPage = createPage();
    await firstPage.onShow();
    await firstPage.onSubmitTap();
    expect(firstPage.data.uncertain).toBe(true);
    expect(postedKeys).toHaveLength(1);
    expect(storage.has(publishIntentStorageKey(buyer.id))).toBe(true);

    const reopened = createPage({ ...EMPTY_LISTING_FORM, imageKeys: [] });
    reply = serveMe();
    await reopened.onShow();
    expect(reopened.data).toMatchObject({
      uncertain: true,
      form: {
        category: validForm.category,
        title: validForm.title,
        price: '28.00',
        conditionLevel: validForm.conditionLevel,
        conditionNote: validForm.conditionNote,
        imageKeys: [PHOTO_KEY],
      },
    });
    expect(reopened.data.photos).toHaveLength(1);
    expect(reopened.data.photos[0]).toMatchObject({
      imageKey: PHOTO_KEY,
      src: `http://127.0.0.1:3000${PHOTO_KEY}`,
      status: 'done',
    });

    reply = (request) => {
      if (serveMe()(request)) return;
      postedKeys.push(request.header['Idempotency-Key']);
      request.success({ statusCode: 201, data: { data: createdListing } });
    };
    await reopened.onSubmitTap();
    expect(postedKeys).toHaveLength(2);
    expect(postedKeys[1]).toBe(postedKeys[0]);
    expect(reopened.data.uncertain).toBe(false);
    expect(storage.has(publishIntentStorageKey(buyer.id))).toBe(false);
    expect(navigation).toContain('navigate:/pages/detail/index?id=created-uuid-1');
  });

  it('keeps pending intents isolated when another account opens the publish page', async () => {
    const otherUser = {
      ...buyer,
      id: 'buyer-2',
      nickname: '王同学',
      avatarKey: 'avatar_leaf',
    };
    const keys: string[] = [];
    let failFirst = true;
    reply = (request) => {
      if (serveMe()(request)) return;
      keys.push(request.header['Idempotency-Key']);
      if (failFirst) {
        failFirst = false;
        request.fail({ errMsg: 'request:fail timeout' });
      } else {
        request.success({ statusCode: 201, data: { data: createdListing } });
      }
    };
    const pageA = createPage();
    await pageA.onShow();
    await pageA.onSubmitTap();
    expect(pageA.data.uncertain).toBe(true);
    expect(keys).toHaveLength(1);
    expect(storage.has(publishIntentStorageKey(buyer.id))).toBe(true);

    storage.set('shuxiang.session.token', 'buyer-b-token');
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: otherUser } });
      } else {
        keys.push(request.header['Idempotency-Key']);
        request.success({ statusCode: 201, data: { data: createdListing } });
      }
    };
    const pageB = createPage({ ...EMPTY_LISTING_FORM, imageKeys: [] });
    await pageB.onShow();
    expect(pageB.data).toMatchObject({ uncertain: false, form: { ...EMPTY_LISTING_FORM, imageKeys: [] } });
    expect(pageB.data.photos).toEqual([]);

    chooseQueue.push(['/tmp/other.jpg']);
    uploadReply = (options) => {
      options.success({
        statusCode: 201,
        data: JSON.stringify({ data: { imageKey: '/uploads/listings/buyer-2/photo.jpg' } }),
      });
    };
    await pageB.onAddPhotoTap();
    pageB.onCategorySelect({ currentTarget: { dataset: { category: 'TEXTBOOK' } } });
    pageB.onConditionSelect({ currentTarget: { dataset: { level: 'LIKE_NEW_90' } } });
    pageB.onFieldInput({
      currentTarget: { dataset: { field: 'title' } },
      detail: { value: validForm.title },
    });
    pageB.onFieldInput({
      currentTarget: { dataset: { field: 'originalPrice' } },
      detail: { value: validForm.originalPrice },
    });
    pageB.onFieldInput({
      currentTarget: { dataset: { field: 'price' } },
      detail: { value: validForm.price },
    });
    pageB.onFieldInput({
      currentTarget: { dataset: { field: 'conditionNote' } },
      detail: { value: validForm.conditionNote },
    });
    await pageB.onSubmitTap();

    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
    // Switching the active account clears the previous user's pending intent.
    expect(storage.has(publishIntentStorageKey(buyer.id))).toBe(false);
    expect(storage.has(publishIntentStorageKey(otherUser.id))).toBe(false);
  });

  it('previews uploaded photos with wx.previewImage', () => {
    const page = createPage();
    page.onPreviewPhoto({
      currentTarget: { dataset: { src: `http://127.0.0.1:3000${PHOTO_KEY}` } },
    });
    expect(previewCalls).toEqual([
      {
        current: `http://127.0.0.1:3000${PHOTO_KEY}`,
        urls: [`http://127.0.0.1:3000${PHOTO_KEY}`],
      },
    ]);
  });
});
