import {
  BOOK_CONDITIONS,
  LISTING_CATEGORIES,
  type BookCondition,
  type Listing,
  type ListingCategory,
  type ListingInput,
} from '../services/api';
import { resolveListingImageKeys } from './listing-image';

export interface ListingFormValues {
  category: ListingCategory | '';
  title: string;
  originalPrice: string;
  price: string;
  conditionLevel: BookCondition | '';
  conditionNote: string;
  /** 卖家实拍图 key 列表（1–4 张，第一张为封面）。 */
  imageKeys: string[];
}

export type ListingFormErrors = Partial<Record<keyof ListingFormValues, string>>;

export interface ListingValidationResult {
  ok: boolean;
  errors: ListingFormErrors;
  input: ListingInput | null;
}

export const EMPTY_LISTING_FORM: ListingFormValues = {
  category: '',
  title: '',
  originalPrice: '',
  price: '',
  conditionLevel: '',
  conditionNote: '',
  imageKeys: [],
};

export const EDITABLE_LISTING_FIELDS = [
  'title',
  'originalPrice',
  'price',
  'conditionNote',
] as const satisfies readonly (keyof ListingFormValues)[];

export const LISTING_ERROR_ORDER = [
  'category',
  'title',
  'imageKeys',
  'originalPrice',
  'price',
  'conditionLevel',
  'conditionNote',
] as const satisfies readonly (keyof ListingFormValues)[];

export interface ListingFormCounts {
  title: number;
  conditionNote: number;
}

export const EMPTY_LISTING_COUNTS: ListingFormCounts = {
  title: 0,
  conditionNote: 0,
};

export function countListingForm(form: ListingFormValues): ListingFormCounts {
  return {
    title: form.title.length,
    conditionNote: form.conditionNote.length,
  };
}

const YUAN_PATTERN = /^\d{1,4}(?:\.\d{1,2})?$/;
export const MAX_LISTING_IMAGES = 4;

/** Parses a yuan input string into integer cents without floating point multiplication. */
export function parseYuanToCents(raw: string): number | null {
  const value = raw.trim();
  if (!YUAN_PATTERN.test(value)) {
    return null;
  }
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isInteger(cents) || cents < 1 || cents > 999999) {
    return null;
  }
  return cents;
}

export function formatCentsForInput(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.max(0, Math.trunc(cents)) : 0;
  return `${Math.floor(safe / 100)}.${String(safe % 100).padStart(2, '0')}`;
}

export function listingToFormValues(listing: Listing): ListingFormValues {
  return {
    category: listing.category,
    title: listing.title,
    originalPrice: formatCentsForInput(listing.originalPriceCents),
    price: formatCentsForInput(listing.priceCents),
    conditionLevel: listing.conditionLevel,
    conditionNote: listing.conditionNote,
    imageKeys: resolveListingImageKeys(listing),
  };
}

export function listingInputToFormValues(input: ListingInput): ListingFormValues {
  return {
    category: input.category,
    title: input.title,
    originalPrice: formatCentsForInput(input.originalPriceCents),
    price: formatCentsForInput(input.priceCents),
    conditionLevel: input.conditionLevel,
    conditionNote: input.conditionNote,
    imageKeys: Array.isArray(input.imageKeys) ? [...input.imageKeys] : [],
  };
}

export function validateListingForm(values: ListingFormValues): ListingValidationResult {
  const errors: ListingFormErrors = {};
  const category = values.category;
  if (!category || !LISTING_CATEGORIES.includes(category)) {
    errors.category = '请选择书籍分类';
  }

  const title = values.title.trim();
  if (!title) {
    errors.title = '请填写书名，最多 40 个字';
  } else if (title.length > 40) {
    errors.title = '书名最多 40 个字';
  }

  const imageKeys = Array.isArray(values.imageKeys)
    ? values.imageKeys
        .filter((key): key is string => typeof key === 'string')
        .map((key) => key.trim())
        .filter((key) => key.length > 0)
    : [];
  if (imageKeys.length === 0) {
    errors.imageKeys = '请至少上传 1 张书籍实拍图，第一张将作为封面';
  } else if (imageKeys.length > MAX_LISTING_IMAGES) {
    errors.imageKeys = `最多上传 ${MAX_LISTING_IMAGES} 张实拍图`;
  }

  const originalPriceCents = parseYuanToCents(values.originalPrice);
  if (originalPriceCents === null) {
    errors.originalPrice = '请输入正确的原价，最多两位小数（0.01–9999.99）';
  }

  const priceCents = parseYuanToCents(values.price);
  if (priceCents === null) {
    errors.price = '请输入正确的二手价，最多两位小数（0.01–9999.99）';
  } else if (originalPriceCents !== null && priceCents > originalPriceCents) {
    errors.price = '二手价不能高于原价';
  }

  const conditionLevel = values.conditionLevel;
  if (!conditionLevel || !BOOK_CONDITIONS.includes(conditionLevel)) {
    errors.conditionLevel = '请选择成色';
  }

  const conditionNote = values.conditionNote.trim();
  if (conditionNote.length < 10 || conditionNote.length > 300) {
    errors.conditionNote = '请用 10–300 字说明书况，如笔记、缺页、磨损';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors, input: null };
  }

  return {
    ok: true,
    errors,
    input: {
      category: category as ListingCategory,
      title,
      originalPriceCents: originalPriceCents as number,
      priceCents: priceCents as number,
      conditionLevel: conditionLevel as BookCondition,
      conditionNote,
      imageKeys,
    },
  };
}
