export const CATEGORIES = [
  { key: 'TEXTBOOK', label: '教材课本', hint: '教材、习题册与课堂用书' },
  { key: 'EXAM_PREP', label: '考研考证', hint: '真题、词汇与备考资料' },
  { key: 'LITERATURE', label: '小说文学', hint: '中外文学与课外阅读' },
  { key: 'REFERENCE', label: '工具词典', hint: '字典、词典与工具书' },
];

export const CONDITIONS = [
  { key: 'BRAND_NEW', label: '全新' },
  { key: 'LIKE_NEW_90', label: '九成新' },
  { key: 'LIKE_NEW_80', label: '八成新' },
  { key: 'GOOD_70', label: '七成新' },
  { key: 'FAIR_60_OR_BELOW', label: '六成新及以下' },
];

const categoryByKey = Object.fromEntries(CATEGORIES.map((item) => [item.key, item]));
const conditionByKey = Object.fromEntries(CONDITIONS.map((item) => [item.key, item]));

export function categoryLabel(key) {
  return categoryByKey[key]?.label ?? '其他';
}

export function categoryHint(key) {
  return categoryByKey[key]?.hint ?? '';
}

export function conditionLabel(key) {
  return conditionByKey[key]?.label ?? '其他';
}

export function formatPrice(cents) {
  const safeCents = Number.isFinite(cents) ? Math.max(0, Math.trunc(cents)) : 0;
  const integerPart = Math.floor(safeCents / 100);
  const fractionPart = String(safeCents % 100).padStart(2, '0');
  return `¥${integerPart}.${fractionPart}`;
}

export function discountText(priceCents, originalPriceCents) {
  if (
    !Number.isFinite(priceCents) ||
    !Number.isFinite(originalPriceCents) ||
    originalPriceCents <= 0
  ) {
    return '';
  }
  if (priceCents < originalPriceCents) {
    const oneDecimal = Math.round((priceCents * 100) / originalPriceCents) / 10;
    return `${oneDecimal.toFixed(1)}折`;
  }
  return priceCents === originalPriceCents ? '原价出让' : '';
}

export function parsePriceToCents(raw) {
  const text = String(raw ?? '').trim();
  const match = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const yuan = Number(match[1]);
  const fraction = (match[2] ?? '').padEnd(2, '0');
  const cents = yuan * 100 + (fraction ? Number(fraction) : 0);
  if (cents < 1 || cents > 999999) return null;
  return cents;
}

export function imageUrlFor(key) {
  if (typeof key !== 'string') return '';
  const trimmed = key.trim();
  if (trimmed.startsWith('/uploads/')) return trimmed;
  if (trimmed.startsWith('uploads/')) return `/${trimmed}`;
  return '';
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function validateListingInput(draft) {
  const errors = {};
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  const note = typeof draft.conditionNote === 'string' ? draft.conditionNote.trim() : '';
  const imageKeys = Array.isArray(draft.imageKeys)
    ? draft.imageKeys.filter((key) => typeof key === 'string' && key.length > 0)
    : [];

  if (title.length < 1 || title.length > 40) {
    errors.title = '书名需为 1–40 个字';
  }
  if (!categoryByKey[draft.category]) {
    errors.category = '请选择书籍分类';
  }
  if (
    !Number.isInteger(draft.originalPriceCents) ||
    draft.originalPriceCents < 1 ||
    draft.originalPriceCents > 999999
  ) {
    errors.originalPriceCents = '请输入正确的原价（0.01–9999.99 元）';
  }
  if (
    !Number.isInteger(draft.priceCents) ||
    draft.priceCents < 1 ||
    draft.priceCents > 999999
  ) {
    errors.priceCents = '请输入正确的售价（0.01–9999.99 元）';
  }
  if (!conditionByKey[draft.conditionLevel]) {
    errors.conditionLevel = '请选择书况';
  }
  if (note.length < 10 || note.length > 300) {
    errors.conditionNote = '书况说明需为 10–300 个字';
  }
  if (imageKeys.length < 1 || imageKeys.length > 4) {
    errors.imageKeys = '请上传 1–4 张实拍图';
  }

  const ok = Object.keys(errors).length === 0;
  return {
    ok,
    errors,
    payload: ok
      ? {
          category: draft.category,
          title,
          originalPriceCents: draft.originalPriceCents,
          priceCents: draft.priceCents,
          conditionLevel: draft.conditionLevel,
          conditionNote: note,
          imageKeys,
        }
      : null,
  };
}
