import {
  BOOK_CONDITIONS,
  LISTING_CATEGORIES,
  type BookCondition,
  type ListingCategory,
} from '../../services/api';
import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import { chooseListingImagePaths, uploadListingImage } from '../../services/upload';
import {
  guardVerifiedPage,
  LOGIN_ROUTE,
  sessionState,
  VERIFICATION_ROUTE,
} from '../../state/session';
import { markBrowseDirty } from '../../state/ui';
import { formatApiError } from '../../utils/errors';
import {
  CATEGORY_OPTIONS,
  CONDITION_OPTIONS,
  formatBeijingTime,
  getStatusLabel,
} from '../../utils/format';
import { resolveListingImageUrl } from '../../utils/listing-image';
import {
  EMPTY_LISTING_COUNTS,
  EMPTY_LISTING_FORM,
  EDITABLE_LISTING_FIELDS,
  LISTING_ERROR_ORDER,
  MAX_LISTING_IMAGES,
  countListingForm,
  listingToFormValues,
  validateListingForm,
  type ListingFormErrors,
  type ListingFormValues,
} from '../../utils/validation';

type EditPhotoStatus = 'uploading' | 'done' | 'failed';

interface EditPhoto {
  localPath: string;
  src: string;
  imageKey: string;
  status: EditPhotoStatus;
}

function photosFromKeys(imageKeys: readonly string[]): EditPhoto[] {
  return imageKeys
    .filter((key) => typeof key === 'string' && key.length > 0)
    .map((key) => ({
      localPath: key,
      src: resolveListingImageUrl(key),
      imageKey: key,
      status: 'done' as const,
    }));
}

function doneImageKeys(photos: readonly EditPhoto[]): string[] {
  return photos
    .filter((photo) => photo.status === 'done' && photo.imageKey)
    .map((photo) => photo.imageKey);
}

interface EditData {
  listingId: string;
  loading: boolean;
  loadError: string;
  categories: typeof CATEGORY_OPTIONS;
  conditions: typeof CONDITION_OPTIONS;
  form: ListingFormValues;
  photos: EditPhoto[];
  errors: ListingFormErrors;
  counts: { title: number; conditionNote: number };
  isLowCondition: boolean;
  status: string;
  statusNotice: string;
  submitting: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  readOnly: boolean;
  pageActive: boolean;
  hasLoaded: boolean;
  loadToken: number;
}

interface EditMethods {
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  loadListing(): Promise<void>;
  onRetryTap(): Promise<void>;
  onFieldInput(event: {
    currentTarget: { dataset: { field?: string } };
    detail: { value: string };
  }): void;
  onCategorySelect(event: { currentTarget: { dataset: { category?: string } } }): void;
  onConditionSelect(event: { currentTarget: { dataset: { level?: string } } }): void;
  onAddPhotoTap(): Promise<void>;
  onRemovePhoto(event: { currentTarget: { dataset: { index?: number | string } } }): void;
  onRetryPhotoTap(event: { currentTarget: { dataset: { index?: number | string } } }): Promise<void>;
  onPreviewPhoto(event: { currentTarget: { dataset: { src?: string } } }): void;
  uploadPhotoAt(localPath: string): Promise<void>;
  applyPhotoSuccess(localPath: string, imageKey: string): void;
  applyPhotoFailure(localPath: string, message: string): void;
  onSubmitTap(): Promise<void>;
  onBackTap(): void;
  onHide(): void;
  onUnload(): void;
  resetForm(): void;
  scrollFirstError(errors: ListingFormErrors): void;
  goBackAfterSave(id: string): void;
}

Page<EditData, EditMethods>({
  data: {
    listingId: '',
    loading: true,
    loadError: '',
    categories: CATEGORY_OPTIONS,
    conditions: CONDITION_OPTIONS,
    form: { ...EMPTY_LISTING_FORM, imageKeys: [] },
    photos: [],
    errors: {},
    counts: { ...EMPTY_LISTING_COUNTS },
    isLowCondition: false,
    status: '',
    statusNotice: '',
    submitting: false,
    feedback: '',
    feedbackKind: '',
    readOnly: false,
    pageActive: false,
    hasLoaded: false,
    loadToken: 0,
  },

  onLoad(options) {
    this.setData({ listingId: options.id ?? '' });
  },

  async onShow() {
    this.setData({ pageActive: true });
    try {
      const user = await guardVerifiedPage();
      if (!user) {
        return;
      }
      this.setData({ readOnly: user.status === 'BANNED' });
      if (!this.data.hasLoaded) {
        await this.loadListing();
      }
    } catch (error) {
      if (this.data.hasLoaded) {
        this.setData({
          feedback: formatApiError(error, '登录状态检查失败，请稍后重试'),
          feedbackKind: 'error',
        });
      } else {
        this.setData({
          loading: false,
          loadError: formatApiError(error, '书目加载失败，请稍后重试'),
        });
      }
    }
  },

  async loadListing() {
    const id = this.data.listingId;
    if (!id) {
      this.setData({
        loading: false,
        hasLoaded: true,
        loadError: '缺少书目编号，无法编辑',
        form: { ...EMPTY_LISTING_FORM, imageKeys: [] },
        photos: [],
      });
      return;
    }
    const loadToken = this.data.loadToken + 1;
    this.setData({
      loadToken,
      loading: true,
      loadError: '',
      feedback: '',
      feedbackKind: '',
    });
    try {
      const listing = await api.getListing(id);
      if (this.data.loadToken !== loadToken) {
        return;
      }
      const user = sessionState.user;
      if (!user || listing.seller.id !== user.id) {
        this.setData({
          loading: false,
          status: listing.status,
          loadError: '无权编辑这本书目，仅发布者本人可以编辑。',
          form: { ...EMPTY_LISTING_FORM, imageKeys: [] },
          photos: [],
        });
        return;
      }
      const statusLabel = getStatusLabel(listing.status);
      if (listing.status !== 'ON_SALE' && listing.status !== 'DELISTED') {
        this.setData({
          loading: false,
          status: listing.status,
          loadError: `当前状态为「${statusLabel}」，不可编辑。`,
          statusNotice: `当前书目状态：${statusLabel}`,
          form: { ...EMPTY_LISTING_FORM, imageKeys: [] },
          photos: [],
          counts: { ...EMPTY_LISTING_COUNTS },
        });
        return;
      }
      const form = listingToFormValues(listing);
      this.setData({
        loading: false,
        loadError: '',
        form,
        photos: photosFromKeys(form.imageKeys),
        errors: {},
        counts: countListingForm(form),
        isLowCondition: form.conditionLevel === 'FAIR_60_OR_BELOW',
        status: listing.status,
        statusNotice:
          listing.status === 'DELISTED'
            ? '该书已主动下架，保存后仍保持已下架，需在「我的发布」另行重新上架。'
            : `保存后仍保持在售，首次发布时间不变（${formatBeijingTime(listing.firstPublishedAt)}）。`,
      });
    } catch (error) {
      if (this.data.loadToken !== loadToken) {
        return;
      }
      if (error instanceof ApiError) {
        if (error.status === 401) {
          wx.reLaunch({ url: LOGIN_ROUTE });
          return;
        }
        if (error.code === 'VERIFICATION_REQUIRED') {
          wx.redirectTo({ url: VERIFICATION_ROUTE });
          return;
        }
      }
      this.setData({
        loading: false,
        loadError: formatApiError(error, '书目加载失败，请稍后重试'),
        form: { ...EMPTY_LISTING_FORM, imageKeys: [] },
        photos: [],
      });
    } finally {
      if (this.data.loadToken === loadToken) {
        this.setData({ hasLoaded: true });
      }
    }
  },

  async onRetryTap() {
    this.setData({ hasLoaded: false, loadError: '', feedback: '', feedbackKind: '' });
    await this.onShow();
  },

  onFieldInput(event) {
    const field = event.currentTarget.dataset.field;
    if (!field || !(EDITABLE_LISTING_FIELDS as readonly string[]).includes(field)) {
      return;
    }
    const key = field as keyof ListingFormValues;
    const form = { ...this.data.form, [key]: event.detail.value };
    this.setData({
      form,
      counts: countListingForm(form),
      errors: { ...this.data.errors, [key]: '' },
    });
  },

  onCategorySelect(event) {
    const category = event.currentTarget.dataset.category;
    if (!category || !(LISTING_CATEGORIES as readonly string[]).includes(category)) {
      return;
    }
    const typed = category as ListingCategory;
    this.setData({
      form: { ...this.data.form, category: typed },
      errors: { ...this.data.errors, category: '' },
    });
  },

  onConditionSelect(event) {
    const level = event.currentTarget.dataset.level;
    if (!level || !(BOOK_CONDITIONS as readonly string[]).includes(level)) {
      return;
    }
    const typed = level as BookCondition;
    this.setData({
      form: { ...this.data.form, conditionLevel: typed },
      isLowCondition: typed === 'FAIR_60_OR_BELOW',
      errors: { ...this.data.errors, conditionLevel: '' },
    });
  },

  async onAddPhotoTap() {
    if (this.data.submitting || this.data.readOnly || this.data.loadError) {
      return;
    }
    const remaining = MAX_LISTING_IMAGES - this.data.photos.length;
    if (remaining <= 0) {
      this.setData({
        errors: { ...this.data.errors, imageKeys: `最多上传 ${MAX_LISTING_IMAGES} 张实拍图` },
      });
      return;
    }
    const selected = await chooseListingImagePaths(remaining);
    const existing = new Set(this.data.photos.map((photo) => photo.localPath));
    const paths = selected
      .filter((path) => typeof path === 'string' && path.length > 0 && !existing.has(path))
      .slice(0, remaining);
    if (paths.length === 0) {
      return;
    }
    const pending: EditPhoto[] = paths.map((localPath) => ({
      localPath,
      src: localPath,
      imageKey: '',
      status: 'uploading',
    }));
    this.setData({
      photos: [...this.data.photos, ...pending],
      errors: { ...this.data.errors, imageKeys: '' },
      feedback: '',
      feedbackKind: '',
    });
    await Promise.all(paths.map((localPath) => this.uploadPhotoAt(localPath)));
  },

  async uploadPhotoAt(localPath) {
    try {
      const { imageKey } = await uploadListingImage(localPath);
      this.applyPhotoSuccess(localPath, imageKey);
    } catch (error) {
      if (error instanceof ApiError && error.tokenInvalidated) {
        this.setData({
          photos: this.data.photos.map((photo) =>
            photo.localPath === localPath ? { ...photo, status: 'failed' as const } : photo,
          ),
        });
        return;
      }
      this.applyPhotoFailure(localPath, formatApiError(error, '图片上传失败，请重试'));
    }
  },

  applyPhotoSuccess(localPath, imageKey) {
    const photos = this.data.photos.map((photo) =>
      photo.localPath === localPath ? { ...photo, imageKey, status: 'done' as const } : photo,
    );
    this.setData({
      photos,
      form: { ...this.data.form, imageKeys: doneImageKeys(photos) },
      errors: { ...this.data.errors, imageKeys: '' },
    });
  },

  applyPhotoFailure(localPath, message) {
    const photos = this.data.photos.map((photo) =>
      photo.localPath === localPath ? { ...photo, status: 'failed' as const } : photo,
    );
    this.setData({
      photos,
      form: { ...this.data.form, imageKeys: doneImageKeys(photos) },
      errors: { ...this.data.errors, imageKeys: message },
    });
  },

  async onRetryPhotoTap(event) {
    if (this.data.submitting) {
      return;
    }
    const index = Number(event.currentTarget.dataset.index);
    const target = Number.isInteger(index) ? this.data.photos[index] : undefined;
    if (!target || target.status !== 'failed') {
      return;
    }
    const photos = this.data.photos.map((photo, photoIndex) =>
      photoIndex === index ? { ...photo, status: 'uploading' as const } : photo,
    );
    this.setData({
      photos,
      errors: { ...this.data.errors, imageKeys: '' },
    });
    await this.uploadPhotoAt(target.localPath);
  },

  onRemovePhoto(event) {
    if (this.data.submitting) {
      return;
    }
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isInteger(index) || index < 0 || index >= this.data.photos.length) {
      return;
    }
    const photos = this.data.photos.filter((_, photoIndex) => photoIndex !== index);
    this.setData({
      photos,
      form: { ...this.data.form, imageKeys: doneImageKeys(photos) },
      errors: { ...this.data.errors, imageKeys: '' },
    });
  },

  onPreviewPhoto(event) {
    const src = event.currentTarget.dataset.src;
    if (!src || typeof wx.previewImage !== 'function') {
      return;
    }
    const urls = this.data.photos
      .filter((photo) => photo.status !== 'failed')
      .map((photo) => photo.src)
      .filter(Boolean);
    if (urls.length === 0) {
      return;
    }
    wx.previewImage({ current: src, urls });
  },

  async onSubmitTap() {
    if (this.data.submitting) {
      return;
    }
    if (this.data.readOnly) {
      this.setData({ feedback: '账号已被封禁，不能编辑书目', feedbackKind: 'error' });
      return;
    }
    if (this.data.loadError || !this.data.listingId) {
      this.setData({ feedback: this.data.loadError || '无法编辑当前书目', feedbackKind: 'error' });
      return;
    }
    if (this.data.photos.some((photo) => photo.status === 'uploading')) {
      this.setData({
        errors: { ...this.data.errors, imageKeys: '图片正在上传，请稍候再保存' },
        feedback: '图片正在上传，请稍候再保存',
        feedbackKind: 'error',
      });
      return;
    }
    if (this.data.photos.some((photo) => photo.status === 'failed')) {
      const message = '有图片上传失败，请点击失败图片重试或删除后再保存';
      const errors = { ...this.data.errors, imageKeys: message };
      this.setData({
        errors,
        feedback: message,
        feedbackKind: 'error',
      });
      this.scrollFirstError(errors);
      return;
    }
    const form: ListingFormValues = {
      ...this.data.form,
      imageKeys: doneImageKeys(this.data.photos),
    };
    const validation = validateListingForm(form);
    if (!validation.ok || !validation.input) {
      this.setData({
        form,
        errors: validation.errors,
        feedback: '请检查标红栏目后再保存',
        feedbackKind: 'error',
      });
      this.scrollFirstError(validation.errors);
      return;
    }

    this.setData({ submitting: true, feedback: '', feedbackKind: '', errors: {} });
    try {
      const updated = await api.updateListing(this.data.listingId, {
        ...validation.input,
      });
      markBrowseDirty();
      this.setData({ loadToken: this.data.loadToken + 1 });
      const nextForm = listingToFormValues(updated);
      const statusLabel = getStatusLabel(updated.status);
      this.setData({
        submitting: false,
        form: nextForm,
        photos: photosFromKeys(nextForm.imageKeys),
        counts: countListingForm(nextForm),
        isLowCondition: nextForm.conditionLevel === 'FAIR_60_OR_BELOW',
        status: updated.status,
        statusNotice:
          updated.status === 'DELISTED'
            ? '该书已主动下架，保存后仍保持已下架，需在「我的发布」另行重新上架。'
            : `保存后仍保持在售，首次发布时间不变（${formatBeijingTime(updated.firstPublishedAt)}）。`,
        feedback: `保存成功，当前状态：${statusLabel}`,
        feedbackKind: 'success',
      });
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '保存成功', icon: 'success' });
      }
      this.goBackAfterSave(updated.id);
    } catch (error) {
      this.setData({ submitting: false });
      if (error instanceof ApiError) {
        if (error.status === 401) {
          wx.reLaunch({ url: LOGIN_ROUTE });
          return;
        }
        if (error.code === 'VERIFICATION_REQUIRED') {
          wx.redirectTo({ url: VERIFICATION_ROUTE });
          return;
        }
        if (
          error.code === 'LISTING_NOT_EDITABLE' ||
          error.code === 'INVALID_STATE_TRANSITION' ||
          error.code === 'LISTING_NOT_FOUND'
        ) {
          const message = formatApiError(error, '书目状态已变化，请刷新后重试');
          await this.loadListing();
          this.setData({ feedback: message, feedbackKind: 'error' });
          return;
        }
      }
      const errors: ListingFormErrors = { ...this.data.errors };
      if (error instanceof ApiError && error.code === 'PRICE_EXCEEDS_ORIGINAL') {
        errors.price = '二手价不能高于原价';
      }
      if (error instanceof ApiError && error.code === 'LISTING_IMAGE_INVALID') {
        errors.imageKeys = '实拍图已失效或不属于当前账号，请删除后重新上传';
      }
      this.setData({
        errors,
        feedback: formatApiError(error, '保存失败，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },

  onBackTap() {
    if (this.data.submitting) {
      return;
    }
    if (typeof getCurrentPages === 'function' && getCurrentPages().length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.switchTab({ url: '/pages/home/index' });
    }
  },

  resetForm() {
    this.setData({
      form: { ...EMPTY_LISTING_FORM, imageKeys: [] },
      photos: [],
      errors: {},
      counts: { ...EMPTY_LISTING_COUNTS },
      isLowCondition: false,
    });
  },

  onHide() {
    this.setData({ pageActive: false });
  },

  onUnload() {
    this.setData({ pageActive: false, loadToken: this.data.loadToken + 1 });
  },

  scrollFirstError(errors) {
    const first = LISTING_ERROR_ORDER.find((field) => Boolean(errors[field]));
    if (first && typeof wx.pageScrollTo === 'function') {
      wx.pageScrollTo({ selector: `#field-${first}`, duration: 200 });
    }
  },

  goBackAfterSave(id) {
    if (this.data.submitting || !this.data.pageActive) {
      return;
    }
    if (typeof getCurrentPages === 'function' && getCurrentPages().length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.redirectTo({ url: `/pages/detail/index?id=${encodeURIComponent(id)}` });
    }
  },
});
