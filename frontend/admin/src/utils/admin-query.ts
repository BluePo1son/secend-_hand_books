import type {
  AdminConditionLevel,
  AdminListingCategory,
  AdminListingStatus,
  AdminReservationStatus,
  AdminUserStatus,
} from '../services/types';

export function shanghaiDate(offsetDays = 0): string {
  const shifted = new Date(Date.now() + 8 * 3600 * 1000 + offsetDays * 24 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function overviewRange(range: '7' | '30' | '90'): { from: string; to: string } {
  return { from: shanghaiDate(-(Number(range) - 1)), to: shanghaiDate(0) };
}

export function formatYuan(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`;
}

export const LISTING_STATUS_LABELS: Record<AdminListingStatus, string> = {
  ON_SALE: '在售',
  RESERVATION_PENDING: '预约待确认',
  RESERVED: '已预约',
  SOLD: '已售出',
  DELISTED: '已下架',
  FORCE_DELISTED: '强制下架',
  REMOVED: '永久移除',
};

export const LISTING_STATUS_COLORS: Record<AdminListingStatus, string> = {
  ON_SALE: 'green',
  RESERVATION_PENDING: 'gold',
  RESERVED: 'blue',
  SOLD: 'default',
  DELISTED: 'default',
  FORCE_DELISTED: 'red',
  REMOVED: 'red',
};

export const LISTING_CATEGORY_LABELS: Record<AdminListingCategory, string> = {
  TEXTBOOK: '教材',
  EXAM_PREP: '考试辅导',
  LITERATURE: '文学',
  REFERENCE: '工具参考',
};

export const CONDITION_LABELS: Record<AdminConditionLevel, string> = {
  BRAND_NEW: '全新',
  LIKE_NEW_90: '九成新',
  LIKE_NEW_80: '八成新',
  GOOD_70: '七成新',
  FAIR_60_OR_BELOW: '六成新及以下',
};

export const RESERVATION_STATUS_LABELS: Record<AdminReservationStatus, string> = {
  PENDING_CONFIRMATION: '待卖家确认',
  CONFIRMED: '已确认',
  COMPLETED: '已完成',
  REJECTED: '已拒绝',
  CANCELLED: '已取消',
  EXPIRED: '已过期',
};

export const RESERVATION_STATUS_COLORS: Record<AdminReservationStatus, string> = {
  PENDING_CONFIRMATION: 'gold',
  CONFIRMED: 'blue',
  COMPLETED: 'green',
  REJECTED: 'red',
  CANCELLED: 'default',
  EXPIRED: 'default',
};

export const USER_STATUS_LABELS: Record<AdminUserStatus, string> = {
  ACTIVE: '正常',
  BANNED: '已封禁',
};

export const CANCEL_ACTOR_LABELS: Record<string, string> = {
  BUYER: '买方取消',
  SELLER: '卖方取消',
  PLATFORM: '平台处置取消',
};

export function listingStatusLabel(status: string): string {
  return LISTING_STATUS_LABELS[status as AdminListingStatus] ?? status;
}

export function listingCategoryLabel(category: string): string {
  return LISTING_CATEGORY_LABELS[category as AdminListingCategory] ?? category;
}

export function conditionLabel(level: string): string {
  return CONDITION_LABELS[level as AdminConditionLevel] ?? level;
}

export function reservationStatusLabel(status: string): string {
  return RESERVATION_STATUS_LABELS[status as AdminReservationStatus] ?? status;
}

export function userStatusLabel(status: string): string {
  return USER_STATUS_LABELS[status as AdminUserStatus] ?? status;
}
