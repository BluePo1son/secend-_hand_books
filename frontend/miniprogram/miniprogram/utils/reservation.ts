import { ApiError } from '../services/api-client';
import type {
  BookingLocation,
  BookingSlot,
  ReservationStatus,
  ReservationView,
} from '../services/api';
import { resolveBookCover } from './book-cover';
import { resolveListingCoverWithFallback } from './listing-image';
import { formatApiError } from './errors';
import {
  CATEGORY_OPTIONS,
  formatPrice,
  getAvatarAsset,
  getStatusLabel,
} from './format';

export const RESERVATION_NOTE_MAX_LENGTH = 100;
export const RESERVATION_REASON_MAX_LENGTH = 100;
export const BOOKING_SAFETY_NOTICE =
  '请在校内公共地点当面验书；确认书况无误后再付款。平台不收取任何费用，请勿提前转账或支付定金。';

const STATUS_LABELS: Record<ReservationStatus, string> = {
  PENDING_CONFIRMATION: '待确认',
  CONFIRMED: '待交易',
  COMPLETED: '已完成',
  REJECTED: '已拒绝',
  CANCELLED: '已取消',
  EXPIRED: '已失效',
};

const CANCELLED_BY_LABELS: Record<string, string> = {
  BUYER: '买家',
  SELLER: '卖家',
  PLATFORM: '平台',
};

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

function shanghaiParts(iso: string): { date: string; time: string; weekday: string } | null {
  const milliseconds = Date.parse(iso);
  if (Number.isNaN(milliseconds)) {
    return null;
  }
  const date = new Date(milliseconds + 8 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    date: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
    time: `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`,
    weekday: WEEKDAYS[date.getUTCDay()] ?? '',
  };
}

export function formatShanghaiDate(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  return shanghaiParts(iso)?.date ?? '—';
}

export function formatShanghaiClock(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  return shanghaiParts(iso)?.time ?? '—';
}

export interface ReservationSlotOption {
  start: string;
  end: string;
  startText: string;
  endText: string;
  rangeText: string;
}

export interface ReservationDateGroup {
  dateKey: string;
  dateLabel: string;
  weekdayLabel: string;
  slots: ReservationSlotOption[];
}

/** Groups server-provided slots for display only; never invents slotEnd or durations. */
export function groupBookingSlots(slots: readonly BookingSlot[]): ReservationDateGroup[] {
  const groups: ReservationDateGroup[] = [];
  const byDate = new Map<string, ReservationDateGroup>();
  for (const slot of slots) {
    const start = shanghaiParts(slot.start);
    const end = shanghaiParts(slot.end);
    if (!start || !end) {
      continue;
    }
    let group = byDate.get(start.date);
    if (!group) {
      const [, month = '', day = ''] = start.date.split('-');
      group = {
        dateKey: start.date,
        dateLabel: `${month}-${day}`,
        weekdayLabel: start.weekday,
        slots: [],
      };
      byDate.set(start.date, group);
      groups.push(group);
    }
    group.slots.push({
      start: slot.start,
      end: slot.end,
      startText: start.time,
      endText: end.time,
      rangeText: `${start.time}–${end.time}`,
    });
  }
  return groups;
}

export function findSlot(slots: readonly BookingSlot[], slotStart: string): BookingSlot | null {
  return slots.find((slot) => slot.start === slotStart) ?? null;
}

export function formatReservationSlotRange(slotStart: string, slotEnd: string): string {
  return `${formatShanghaiDate(slotStart)} ${formatShanghaiClock(slotStart)}–${formatShanghaiClock(slotEnd)}`;
}

export function validateReservationNote(raw: string): {
  ok: boolean;
  note: string;
  length: number;
  message: string;
} {
  const note = raw.trim();
  const length = Array.from(note).length;
  if (length > RESERVATION_NOTE_MAX_LENGTH) {
    return { ok: false, note, length, message: '备注最多 100 个字符' };
  }
  return { ok: true, note, length, message: '' };
}

export function validateReservationReason(raw: string): {
  ok: boolean;
  reason: string;
  length: number;
  message: string;
} {
  const reason = raw.trim();
  const length = Array.from(reason).length;
  if (length > RESERVATION_REASON_MAX_LENGTH) {
    return { ok: false, reason, length, message: '原因最多 100 个字符' };
  }
  return { ok: true, reason, length, message: '' };
}

export type ReservationDraftValidation =
  | {
      ok: true;
      payload: { slotStart: string; locationId: string; note: string };
    }
  | { ok: false; field: 'slot' | 'location' | 'note'; message: string };

export function validateReservationForm(input: {
  slotStart: string;
  availableSlotStarts: readonly string[];
  locationId: string;
  availableLocationIds: readonly string[];
  note: string;
}): ReservationDraftValidation {
  if (!input.slotStart || !input.availableSlotStarts.includes(input.slotStart)) {
    return { ok: false, field: 'slot', message: '请选择当前可预约的时段' };
  }
  if (!input.locationId || !input.availableLocationIds.includes(input.locationId)) {
    return { ok: false, field: 'location', message: '请选择当前启用的预约地点' };
  }
  const note = validateReservationNote(input.note);
  if (!note.ok) {
    return { ok: false, field: 'note', message: note.message };
  }
  return {
    ok: true,
    payload: { slotStart: input.slotStart, locationId: input.locationId, note: note.note },
  };
}

export function enabledLocations(locations: readonly BookingLocation[]): BookingLocation[] {
  return locations.filter((location) => location.enabled === true);
}

const RESERVATION_ERROR_MESSAGES: Record<string, string> = {
  RESERVATION_CONFLICT: '手慢了，该书已被预约',
  LISTING_NOT_AVAILABLE: '书目状态已变化，当前不可预约',
  CANNOT_RESERVE_OWN_LISTING: '不能预约自己发布的书目',
  SLOT_NOT_BOOKABLE: '该时段已不可预约，请重新选择',
  LOCATION_NOT_AVAILABLE: '该地点已不可预约，请重新选择',
  RESERVATION_NOTE_TOO_LONG: '备注最多 100 个字符',
  REASON_TOO_LONG: '原因最多 100 个字符',
  RESERVATION_NOT_FOUND: '预约不存在或不可访问',
  INVALID_STATE_TRANSITION: '预约状态已变化，请刷新后重试',
  IDEMPOTENCY_KEY_REQUIRED: '预约提交校验标识缺失，请重新提交',
  INVALID_IDEMPOTENCY_KEY: '预约提交校验标识无效，请重新提交',
  IDEMPOTENCY_KEY_CONFLICT: '上次预约结果尚未确认，请先到「我的预约」核对后再试',
  CONTENT_SECURITY_UNAVAILABLE: '内容安全服务暂时不可用，请稍后重试',
};

export function formatReservationError(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof ApiError) {
    const specific = RESERVATION_ERROR_MESSAGES[error.code];
    if (specific) {
      return error.requestId ? `${specific}（参考编号：${error.requestId}）` : specific;
    }
  }
  return formatApiError(error, fallback);
}

export function reservationStatusLabel(
  status: ReservationStatus,
  cancelledBy?: string | null,
): string {
  if (status === 'CANCELLED' && cancelledBy === 'PLATFORM') {
    return '已取消（平台处置）';
  }
  return STATUS_LABELS[status] ?? status;
}

function categoryFromPlaceholder(placeholder: string) {
  const match = CATEGORY_OPTIONS.find((category) => category.cover.endsWith(`/${placeholder}.png`));
  return match?.key ?? 'TEXTBOOK';
}

export interface ReservationViewItem {
  id: string;
  listingId: string;
  status: ReservationStatus;
  statusLabel: string;
  isPending: boolean;
  isOverdue: boolean;
  overdueText: string;
  statusHint: string;
  listingTitle: string;
  listingPriceText: string;
  listingCover: string;
  listingFallbackCover: string;
  listingStatusLabel: string;
  canOpenListing: boolean;
  counterpartName: string;
  counterpartAvatar: string;
  slotStart: string;
  slotEnd: string;
  slotRangeText: string;
  locationName: string;
  note: string;
  noteText: string;
  createdAtText: string;
  updatedAtText: string;
  confirmationDeadlineText: string;
  respondedAtText: string;
  completedAtText: string;
  cancelledAtText: string;
  cancelledByLabel: string;
  reasonLabel: string;
  reasonText: string;
  hasReason: boolean;
  conversationId: string | null;
  canEnterConversation: boolean;
  canAccept: boolean;
  canReject: boolean;
  canCancel: boolean;
  canComplete: boolean;
}

function formatOptionalTime(iso: string | null): string {
  return iso ? `${formatShanghaiDate(iso)} ${formatShanghaiClock(iso)}` : '—';
}

function statusHintFor(status: ReservationStatus): string {
  switch (status) {
    case 'PENDING_CONFIRMATION':
      return '预约已提交，等待卖家确认';
    case 'CONFIRMED':
      return '卖家已接受，请按约定地点当面交易';
    case 'COMPLETED':
      return '交易已完成';
    case 'REJECTED':
      return '卖家已拒绝本次预约';
    case 'CANCELLED':
      return '预约已取消';
    case 'EXPIRED':
      return '待确认已失效，书目已恢复在售';
    default:
      return '';
  }
}

export function toReservationViewItem(reservation: ReservationView): ReservationViewItem {
  const cancelledByPlatform = reservation.status === 'CANCELLED' && reservation.cancelledBy === 'PLATFORM';
  const listingFallbackCover = resolveBookCover(
    reservation.listing.title,
    categoryFromPlaceholder(reservation.listing.coverPlaceholder),
  );
  let reasonLabel = '';
  let reasonText = '';
  if (reservation.status === 'REJECTED') {
    reasonLabel = '拒绝原因';
    reasonText = reservation.rejectReason?.trim() || '卖家未填写';
  } else if (reservation.status === 'CANCELLED') {
    reasonLabel = '取消原因';
    reasonText = reservation.cancelReason?.trim() || (cancelledByPlatform ? '平台处置' : '未填写');
  }
  return {
    id: reservation.id,
    listingId: reservation.listingId,
    status: reservation.status,
    statusLabel: reservationStatusLabel(reservation.status, reservation.cancelledBy),
    isPending: reservation.status === 'PENDING_CONFIRMATION',
    isOverdue: reservation.isOverdue === true,
    overdueText: reservation.isOverdue === true ? '已超过约定时间，待确认结果' : '',
    statusHint: statusHintFor(reservation.status),
    listingTitle: reservation.listing.title,
    listingPriceText: formatPrice(reservation.listing.priceCents),
    listingCover: resolveListingCoverWithFallback(
      reservation.listing,
      listingFallbackCover,
    ),
    listingFallbackCover,
    listingStatusLabel: getStatusLabel(reservation.listing.status),
    canOpenListing: reservation.listing.status !== 'REMOVED' && reservation.listing.status !== 'FORCE_DELISTED',
    counterpartName: reservation.counterpart.nickname,
    counterpartAvatar: getAvatarAsset(reservation.counterpart.avatarKey),
    slotStart: reservation.slotStart,
    slotEnd: reservation.slotEnd,
    slotRangeText: formatReservationSlotRange(reservation.slotStart, reservation.slotEnd),
    locationName: reservation.locationNameSnapshot,
    note: reservation.note,
    noteText: reservation.note.trim() || '无备注',
    createdAtText: formatOptionalTime(reservation.createdAt),
    updatedAtText: formatOptionalTime(reservation.updatedAt),
    confirmationDeadlineText: formatOptionalTime(reservation.confirmationDeadline),
    respondedAtText: formatOptionalTime(reservation.respondedAt),
    completedAtText: formatOptionalTime(reservation.completedAt),
    cancelledAtText: formatOptionalTime(reservation.cancelledAt),
    cancelledByLabel: reservation.cancelledBy
      ? CANCELLED_BY_LABELS[reservation.cancelledBy] ?? reservation.cancelledBy
      : '—',
    reasonLabel,
    reasonText,
    hasReason: Boolean(reasonLabel),
    conversationId: reservation.conversationId,
    canEnterConversation: reservation.canEnterConversation && Boolean(reservation.conversationId),
    canAccept: reservation.actions.canAccept,
    canReject: reservation.actions.canReject,
    canCancel: reservation.actions.canCancel,
    canComplete: reservation.actions.canComplete,
  };
}
