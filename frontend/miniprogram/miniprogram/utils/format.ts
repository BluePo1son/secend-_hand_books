import type {
  BookCondition,
  Listing,
  ListingCategory,
  ListingStatus,
} from '../services/api';
import type { CampusVerificationStatus } from '../services/api-client';
import { ASSET_BASE_URL } from '../config';
import { resolveBookCover } from './book-cover';
import { resolveListingImageUrls } from './listing-image';

export interface CategoryMeta {
  key: ListingCategory;
  label: string;
  cover: string;
  hint: string;
}

export interface ConditionMeta {
  key: BookCondition;
  label: string;
  icon: string;
  description: string;
}

export const CATEGORY_OPTIONS: readonly CategoryMeta[] = [
  {
    key: 'TEXTBOOK',
    label: '教材课本',
    cover: '/assets/covers/cover_textbook.png',
    hint: '教材、习题册与课堂用书',
  },
  {
    key: 'EXAM_PREP',
    label: '考研考证',
    cover: '/assets/covers/cover_exam_prep.png',
    hint: '真题、词汇与备考资料',
  },
  {
    key: 'LITERATURE',
    label: '小说文学',
    cover: '/assets/covers/cover_literature.png',
    hint: '中外文学与课外阅读',
  },
  {
    key: 'REFERENCE',
    label: '工具词典',
    cover: '/assets/covers/cover_reference.png',
    hint: '字典、词典与工具书',
  },
];

export const CONDITION_OPTIONS: readonly ConditionMeta[] = [
  {
    key: 'BRAND_NEW',
    label: '全新',
    icon: '/assets/conditions/brand_new.png',
    description: '未拆封或从未使用，无阅读、书写痕迹',
  },
  {
    key: 'LIKE_NEW_90',
    label: '九成新',
    icon: '/assets/conditions/like_new_90.png',
    description: '几乎无使用痕迹，封面书脊完整，可有极少量标注',
  },
  {
    key: 'LIKE_NEW_80',
    label: '八成新',
    icon: '/assets/conditions/like_new_80.png',
    description: '有正常使用痕迹，少量笔记或划线，无缺页',
  },
  {
    key: 'GOOD_70',
    label: '七成新',
    icon: '/assets/conditions/good_70.png',
    description: '明显使用痕迹，较多笔记/划线或边角磨损，正文完整',
  },
  {
    key: 'FAIR_60_OR_BELOW',
    label: '六成新及以下',
    icon: '/assets/conditions/fair_60_or_below.png',
    description: '明显破损、污渍、缺页、脱页或大量书写，须具体披露',
  },
];

const categoryByKey = Object.fromEntries(
  CATEGORY_OPTIONS.map((item) => [item.key, item]),
) as Record<ListingCategory, CategoryMeta>;

const conditionByKey = Object.fromEntries(
  CONDITION_OPTIONS.map((item) => [item.key, item]),
) as Record<BookCondition, ConditionMeta>;

const STATUS_LABELS: Record<ListingStatus, string> = {
  ON_SALE: '在售',
  RESERVATION_PENDING: '预约中',
  RESERVED: '已预约',
  SOLD: '已售出',
  DELISTED: '已下架（主动下架）',
  FORCE_DELISTED: '已下架（运营强制）',
  REMOVED: '已移除',
};

const VERIFICATION_LABELS: Record<CampusVerificationStatus, string> = {
  UNVERIFIED: '未认证',
  PENDING: '审核中',
  VERIFIED: '已认证',
  REJECTED: '未通过',
};

const AVATAR_ASSETS: Record<string, string> = {
  avatar_default: '/assets/avatars/avatar_default.png',
  avatar_leaf: '/assets/avatars/avatar_leaf.png',
  avatar_sun: '/assets/avatars/avatar_sun.png',
};

export function getCategoryMeta(category: ListingCategory): CategoryMeta {
  return categoryByKey[category];
}

export function getConditionMeta(level: BookCondition): ConditionMeta {
  return conditionByKey[level];
}

export function getStatusLabel(status: ListingStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function getVerificationLabel(status: CampusVerificationStatus): string {
  return VERIFICATION_LABELS[status] ?? status;
}

/** 预设头像 key（avatar_default / avatar_leaf / avatar_sun）。 */
export function isPresetAvatarKey(avatarKey: string): boolean {
  return Object.prototype.hasOwnProperty.call(AVATAR_ASSETS, avatarKey);
}

/** 用户上传的自定义头像 key（/uploads/avatars/<userId>/<uuid>.<ext>）。 */
export function isUploadedAvatarKey(avatarKey: string): boolean {
  return typeof avatarKey === 'string' && avatarKey.startsWith('/uploads/avatars/');
}

/**
 * 解析头像地址：预设头像使用本地静态资源；上传头像拼接后端静态源站；
 * 其他未知值回退默认头像，避免出现破图。
 */
export function getAvatarAsset(avatarKey: string): string {
  const key = typeof avatarKey === 'string' ? avatarKey.trim() : '';
  if (key.startsWith('/uploads/avatars/')) {
    return `${ASSET_BASE_URL}${key}`;
  }
  return AVATAR_ASSETS[key] ?? AVATAR_ASSETS.avatar_default;
}

/** Formats integer cents as yuan without ever converting the amount to a float. */
export function formatPrice(cents: number): string {
  const safeCents = Number.isFinite(cents) ? Math.max(0, Math.trunc(cents)) : 0;
  const integerPart = Math.floor(safeCents / 100);
  const fractionPart = String(safeCents % 100).padStart(2, '0');
  return `¥${integerPart}.${fractionPart}`;
}

export interface PriceView {
  priceText: string;
  originalText: string;
  originalStruck: boolean;
  discountText: string;
  belowOriginal: boolean;
}

export function getPriceView(priceCents: number, originalPriceCents: number): PriceView {
  const belowOriginal = priceCents < originalPriceCents;
  const equalOriginal = priceCents === originalPriceCents;
  const oneDecimal = belowOriginal
    ? Math.round((priceCents * 100) / originalPriceCents) / 10
    : 0;
  return {
    priceText: formatPrice(priceCents),
    originalText: formatPrice(originalPriceCents),
    originalStruck: belowOriginal,
    discountText: belowOriginal ? `${oneDecimal.toFixed(1)}折` : equalOriginal ? '原价出让' : '',
    belowOriginal,
  };
}

/** Formats an ISO timestamp in Asia/Shanghai (UTC+8, no daylight saving). */
export function formatBeijingTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const milliseconds = Date.parse(iso);
  if (Number.isNaN(milliseconds)) {
    return '—';
  }
  const beijing = new Date(milliseconds + 8 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${beijing.getUTCFullYear()}-${pad(beijing.getUTCMonth() + 1)}-${pad(
    beijing.getUTCDate(),
  )} ${pad(beijing.getUTCHours())}:${pad(beijing.getUTCMinutes())}`;
}

export interface ListingCardView extends PriceView {
  id: string;
  title: string;
  category: ListingCategory;
  categoryLabel: string;
  /** 按书名匹配的真实书封（未命中时回退到同类真实封面）。 */
  cover: string;
  /** 卖家实拍封面（完整地址）；历史书目为空字符串，由 cover 回退。 */
  coverImage: string;
  coverSource: 'PLATFORM' | 'SELLER';
  coverImageKey: string;
  conditionKey: BookCondition;
  conditionLabel: string;
  conditionIcon: string;
  sellerName: string;
  sellerAvatar: string;
  sellerVerified: boolean;
}

export interface ListingDetailView extends ListingCardView {
  sellerId: string;
  conditionDescription: string;
  conditionNote: string;
  status: ListingStatus;
  statusLabel: string;
  publishedAt: string;
  completedDeals: number;
  /** 卖家实拍图完整地址列表（1–4 张）。 */
  images: string[];
}

export function toListingCardView(listing: Listing): ListingCardView {
  const category = getCategoryMeta(listing.category);
  const condition = getConditionMeta(listing.conditionLevel);
  const images = resolveListingImageUrls(listing);
  return {
    id: listing.id,
    title: listing.title,
    category: listing.category,
    categoryLabel: category.label,
    cover: resolveBookCover(listing.title, listing.category),
    coverImage: images[0] ?? '',
    coverSource: images.length > 0 ? 'SELLER' : 'PLATFORM',
    coverImageKey: listing.coverImageKey ?? '',
    conditionKey: listing.conditionLevel,
    conditionLabel: condition.label,
    conditionIcon: condition.icon,
    ...getPriceView(listing.priceCents, listing.originalPriceCents),
    sellerName: listing.seller.nickname,
    sellerAvatar: getAvatarAsset(listing.seller.avatarKey),
    sellerVerified: listing.seller.verified,
  };
}

export function toListingDetailView(listing: Listing): ListingDetailView {
  const condition = getConditionMeta(listing.conditionLevel);
  const images = resolveListingImageUrls(listing);
  return {
    ...toListingCardView(listing),
    sellerId: listing.seller.id,
    conditionDescription: condition.description,
    conditionNote: listing.conditionNote,
    status: listing.status,
    statusLabel: getStatusLabel(listing.status),
    publishedAt: formatBeijingTime(listing.firstPublishedAt),
    completedDeals: listing.seller.completedDeals,
    images,
  };
}
