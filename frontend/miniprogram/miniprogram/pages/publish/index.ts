import {
  BOOK_CONDITIONS,
  LISTING_CATEGORIES,
  type BookCondition,
  type ListingCategory,
} from '../../services/api';
import { ApiError } from '../../services/api-client';
import {
  createPublishIntentManager,
} from '../../services/idempotency';
import { api, runtimeStorage } from '../../services/runtime';
import {
  guardVerifiedPage,
  LOGIN_ROUTE,
  VERIFICATION_ROUTE,
} from '../../state/session';
import {
  consumePublishPreset,
  markBrowseDirty,
} from '../../state/ui';
import { resolveBookCover } from '../../utils/book-cover';
import { formatApiError, isUncertainError } from '../../utils/errors';
import {
  CATEGORY_OPTIONS,
  CONDITION_OPTIONS,
} from '../../utils/format';
import {
  EMPTY_LISTING_COUNTS,
  EMPTY_LISTING_FORM,
  EDITABLE_LISTING_FIELDS,
  LISTING_ERROR_ORDER,
  countListingForm,
  listingInputToFormValues,
  validateListingForm,
  type ListingFormErrors,
  type ListingFormValues,
} from '../../utils/validation';

function coverPreviewFor(title: string, category: string): string {
  return category ? resolveBookCover(title, category) : '';
}

function intentManagerFor(ownerId: string) {
  return createPublishIntentManager({ ownerId, storage: runtimeStorage });
}

interface PublishData {
  categories: typeof CATEGORY_OPTIONS;
  conditions: typeof CONDITION_OPTIONS;
  form: ListingFormValues;
  errors: ListingFormErrors;
  counts: { title: number; author: number; conditionNote: number };
  coverPreview: string;
  isLowCondition: boolean;
  submitting: boolean;
  uncertain: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  readOnly: boolean;
  initialized: boolean;
  activeUserId: string;
}

interface PublishMethods {
  onShow(): Promise<void>;
  onFieldInput(event: {
    currentTarget: { dataset: { field?: string } };
    detail: { value: string };
  }): void;
  onCategorySelect(event: { currentTarget: { dataset: { category?: string } } }): void;
  onConditionSelect(event: { currentTarget: { dataset: { level?: string } } }): void;
  onSubmitTap(): Promise<void>;
  onDiscardPendingTap(): void;
  onMyListingsTap(): void;
  resetForm(): void;
  scrollFirstError(errors: ListingFormErrors): void;
}

Page<PublishData, PublishMethods>({
  data: {
    categories: CATEGORY_OPTIONS,
    conditions: CONDITION_OPTIONS,
    form: { ...EMPTY_LISTING_FORM },
    errors: {},
    counts: { ...EMPTY_LISTING_COUNTS },
    coverPreview: '',
    isLowCondition: false,
    submitting: false,
    uncertain: false,
    feedback: '',
    feedbackKind: '',
    readOnly: false,
    initialized: false,
    activeUserId: '',
  },

  async onShow() {
    try {
      const user = await guardVerifiedPage();
      if (!user) {
        return;
      }
      this.setData({ readOnly: user.status === 'BANNED', activeUserId: user.id });
      if (!this.data.initialized) {
        const pending = intentManagerFor(user.id).peek();
        if (pending) {
          const restoredForm = listingInputToFormValues(pending.payload);
          consumePublishPreset();
          this.setData({
            initialized: true,
            form: restoredForm,
            counts: countListingForm(restoredForm),
            errors: {},
            coverPreview: coverPreviewFor(restoredForm.title, restoredForm.category),
            isLowCondition: restoredForm.conditionLevel === 'FAIR_60_OR_BELOW',
            uncertain: true,
            feedback:
              '检测到上次发布结果未知，已恢复原填写内容。点击“重新发布”将沿用同一请求标识。',
            feedbackKind: 'error',
          });
          return;
        }
        this.setData({ initialized: true });
      }
      if (!this.data.form.category) {
        const preset = consumePublishPreset();
        if (preset && (LISTING_CATEGORIES as readonly string[]).includes(preset)) {
          this.setData({
            form: { ...this.data.form, category: preset },
            coverPreview: coverPreviewFor(this.data.form.title, preset),
            errors: { ...this.data.errors, category: '' },
          });
        }
      } else {
        consumePublishPreset();
      }
    } catch (error) {
      this.setData({
        feedback: formatApiError(error, '登录状态检查失败，请稍后重试'),
        feedbackKind: 'error',
      });
    }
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
    const typedCategory = category as ListingCategory;
    this.setData({
      form: { ...this.data.form, category: typedCategory },
      coverPreview: coverPreviewFor(this.data.form.title, typedCategory),
      errors: { ...this.data.errors, category: '' },
      feedback: '',
      feedbackKind: '',
    });
  },

  onConditionSelect(event) {
    const level = event.currentTarget.dataset.level;
    if (!level || !(BOOK_CONDITIONS as readonly string[]).includes(level)) {
      return;
    }
    const typedLevel = level as BookCondition;
    this.setData({
      form: { ...this.data.form, conditionLevel: typedLevel },
      isLowCondition: typedLevel === 'FAIR_60_OR_BELOW',
      errors: { ...this.data.errors, conditionLevel: '' },
      feedback: '',
      feedbackKind: '',
    });
  },

  async onSubmitTap() {
    if (this.data.submitting) {
      return;
    }
    if (this.data.readOnly) {
      this.setData({ feedback: '账号已被封禁，不能发布书目', feedbackKind: 'error' });
      return;
    }
    const validation = validateListingForm(this.data.form);
    if (!validation.ok || !validation.input) {
      this.setData({
        errors: validation.errors,
        feedback: '请检查标红栏目后再提交',
        feedbackKind: 'error',
      });
      this.scrollFirstError(validation.errors);
      return;
    }

    const ownerId = this.data.activeUserId;
    if (!ownerId) {
      this.setData({ feedback: '登录状态已失效，请返回登录页重试', feedbackKind: 'error' });
      return;
    }
    const intentManager = intentManagerFor(ownerId);
    const prepared = intentManager.prepare(validation.input);
    if (prepared.kind === 'mismatch') {
      this.setData({
        uncertain: true,
        feedback: '上次发布结果未知。请恢复原表单内容重试，或先到「我的发布」核对后再重新发起。',
        feedbackKind: 'error',
      });
      return;
    }

    this.setData({
      submitting: true,
      uncertain: prepared.kind === 'retry',
      feedback: '',
      feedbackKind: '',
      errors: {},
    });

    try {
      const created = await api.createListing(prepared.intent.payload, prepared.intent.key);
      intentManager.settle();
      markBrowseDirty();
      this.resetForm();
      this.setData({
        submitting: false,
        feedback: '发布成功，正在打开书目详情…',
        feedbackKind: 'success',
      });
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '发布成功', icon: 'success' });
      }
      wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(created.id)}` });
    } catch (error) {
      if (isUncertainError(error)) {
        this.setData({
          submitting: false,
          uncertain: true,
          feedback: `${formatApiError(
            error,
            '网络异常，发布结果未知',
          )}。请点击“重新发布”沿用同一请求标识。`,
          feedbackKind: 'error',
        });
        return;
      }

      intentManager.settle();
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
      const errors: ListingFormErrors = { ...this.data.errors };
      if (error instanceof ApiError && error.code === 'PRICE_EXCEEDS_ORIGINAL') {
        errors.price = '二手价不能高于原价';
      }
      this.setData({
        submitting: false,
        uncertain: false,
        errors,
        feedback: formatApiError(error, '发布失败，请稍后重试'),
        feedbackKind: 'error',
      });
    }
  },

  onDiscardPendingTap() {
    if (this.data.submitting || !this.data.uncertain) {
      return;
    }
    if (this.data.activeUserId) {
      intentManagerFor(this.data.activeUserId).discard();
    }
    this.setData({
      uncertain: false,
      feedback: '已放弃上次待确认的发布。再次提交将使用新的请求标识，请先核对「我的发布」以免重复。',
      feedbackKind: 'error',
    });
  },

  onMyListingsTap() {
    wx.navigateTo({ url: '/pages/my-listings/index' });
  },

  resetForm() {
    this.setData({
      form: { ...EMPTY_LISTING_FORM },
      errors: {},
      counts: { ...EMPTY_LISTING_COUNTS },
      coverPreview: '',
      isLowCondition: false,
      uncertain: false,
    });
  },

  scrollFirstError(errors) {
    const first = LISTING_ERROR_ORDER.find((field) => Boolean(errors[field]));
    if (first && typeof wx.pageScrollTo === 'function') {
      wx.pageScrollTo({ selector: `#field-${first}`, duration: 200 });
    }
  },
});
