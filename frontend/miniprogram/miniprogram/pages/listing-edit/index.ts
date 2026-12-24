import {
  BOOK_CONDITIONS,
  LISTING_CATEGORIES,
  type BookCondition,
  type ListingCategory,
} from '../../services/api';
import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  guardVerifiedPage,
  LOGIN_ROUTE,
  sessionState,
  VERIFICATION_ROUTE,
} from '../../state/session';
import { markBrowseDirty } from '../../state/ui';
import { resolveBookCover } from '../../utils/book-cover';
import { formatApiError } from '../../utils/errors';
import {
  CATEGORY_OPTIONS,
  CONDITION_OPTIONS,
  formatBeijingTime,
  getStatusLabel,
} from '../../utils/format';
import {
  EMPTY_LISTING_COUNTS,
  EMPTY_LISTING_FORM,
  EDITABLE_LISTING_FIELDS,
  LISTING_ERROR_ORDER,
  countListingForm,
  listingToFormValues,
  validateListingForm,
  type ListingFormErrors,
  type ListingFormValues,
} from '../../utils/validation';

function coverPreviewFor(title: string, category: string): string {
  return category ? resolveBookCover(title, category) : '';
}

interface EditData {
  listingId: string;
  loading: boolean;
  loadError: string;
  categories: typeof CATEGORY_OPTIONS;
  conditions: typeof CONDITION_OPTIONS;
  form: ListingFormValues;
  errors: ListingFormErrors;
  counts: { title: number; author: number; conditionNote: number };
  coverPreview: string;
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
    form: { ...EMPTY_LISTING_FORM },
    errors: {},
    counts: { ...EMPTY_LISTING_COUNTS },
    coverPreview: '',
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
        form: { ...EMPTY_LISTING_FORM },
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
          form: { ...EMPTY_LISTING_FORM },
          coverPreview: '',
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
          form: { ...EMPTY_LISTING_FORM },
          counts: { ...EMPTY_LISTING_COUNTS },
          coverPreview: coverPreviewFor(listing.title, listing.category),
        });
        return;
      }
      const form = listingToFormValues(listing);
      this.setData({
        loading: false,
        loadError: '',
        form,
        errors: {},
        counts: countListingForm(form),
        coverPreview: coverPreviewFor(listing.title, listing.category),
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
        form: { ...EMPTY_LISTING_FORM },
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
      ...(key === 'title' && form.category
        ? { coverPreview: coverPreviewFor(form.title, form.category) }
        : {}),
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
      coverPreview: coverPreviewFor(this.data.form.title, typed),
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
    const validation = validateListingForm(this.data.form);
    if (!validation.ok || !validation.input) {
      this.setData({
        errors: validation.errors,
        feedback: '请检查标红栏目后再保存',
        feedbackKind: 'error',
      });
      this.scrollFirstError(validation.errors);
      return;
    }

    this.setData({ submitting: true, feedback: '', feedbackKind: '', errors: {} });
    try {
      const updated = await api.updateListing(this.data.listingId, validation.input);
      markBrowseDirty();
      this.setData({ loadToken: this.data.loadToken + 1 });
      const form = listingToFormValues(updated);
      const statusLabel = getStatusLabel(updated.status);
      this.setData({
        submitting: false,
        form,
        counts: countListingForm(form),
        coverPreview: coverPreviewFor(updated.title, updated.category),
        isLowCondition: form.conditionLevel === 'FAIR_60_OR_BELOW',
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
      this.setData({
        errors:
          error instanceof ApiError && error.code === 'PRICE_EXCEEDS_ORIGINAL'
            ? { ...this.data.errors, price: '二手价不能高于原价' }
            : this.data.errors,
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
      form: { ...EMPTY_LISTING_FORM },
      errors: {},
      counts: { ...EMPTY_LISTING_COUNTS },
      coverPreview: '',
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
