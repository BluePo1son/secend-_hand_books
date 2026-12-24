import type {
  ConversationEntryView,
  ConversationView,
  ListingStatus,
  ReservationCardSnapshot,
} from '../services/api';
import { resolveBookCover } from './book-cover';
import {
  formatBeijingTime,
  formatPrice,
  getAvatarAsset,
  getStatusLabel,
} from './format';

const SENDABLE_STATUSES: readonly ListingStatus[] = [
  'ON_SALE',
  'RESERVATION_PENDING',
  'RESERVED',
];

const CARD_STATUS_LABELS: Record<string, string> = {
  PENDING_CONFIRMATION: '待确认',
  CONFIRMED: '已确认，待交易',
  CANCELLED: '已取消',
  REJECTED: '已拒绝',
  EXPIRED: '已失效',
  COMPLETED: '已完成',
};

export interface ConversationItemView {
  id: string;
  counterpartName: string;
  counterpartAvatar: string;
  listingTitle: string;
  listingCover: string;
  listingPriceText: string;
  listingStatus: ListingStatus;
  listingStatusLabel: string;
  preview: string;
  timeText: string;
  unreadCount: number;
  unreadText: string;
  hasUnread: boolean;
}

export interface ConversationHeaderView {
  id: string;
  listingId: string;
  counterpartId: string;
  counterpartName: string;
  counterpartAvatar: string;
  listingTitle: string;
  listingCover: string;
  listingPriceText: string;
  listingStatus: ListingStatus;
  listingStatusLabel: string;
  canOpenDetail: boolean;
}

export interface ReservationCardView {
  slotStartText: string;
  slotEndText: string;
  locationName: string;
  note: string;
  statusLabel: string;
}

export interface ChatEntryView {
  id: string;
  kind: 'TEXT' | 'RESERVATION_CARD';
  isMine: boolean;
  avatar: string;
  body: string;
  timeText: string;
  card: ReservationCardView | null;
}

export interface ChatAvatarContext {
  currentUserAvatar: string;
  counterpartAvatar: string;
}

function unreadText(count: number): string {
  return count > 99 ? '99+' : String(count);
}

export function toConversationItemView(conversation: ConversationView): ConversationItemView {
  return {
    id: conversation.id,
    counterpartName: conversation.counterpart.nickname,
    counterpartAvatar: getAvatarAsset(conversation.counterpart.avatarKey),
    listingTitle: conversation.listing.title,
    listingCover: resolveBookCover(conversation.listing.title, conversation.listing.category),
    listingPriceText: formatPrice(conversation.listing.priceCents),
    listingStatus: conversation.listing.status,
    listingStatusLabel: getStatusLabel(conversation.listing.status),
    preview:
      conversation.lastEntryPreview ??
      (conversation.lastEntryKind === 'RESERVATION_CARD' ? '预约卡片' : '暂无消息'),
    timeText: formatBeijingTime(conversation.lastEntryAt),
    unreadCount: conversation.unreadCount,
    unreadText: unreadText(conversation.unreadCount),
    hasUnread: conversation.unreadCount > 0,
  };
}

export function toConversationHeaderView(conversation: ConversationView): ConversationHeaderView {
  return {
    id: conversation.id,
    listingId: conversation.listingId,
    counterpartId: conversation.counterpart.id,
    counterpartName: conversation.counterpart.nickname,
    counterpartAvatar: getAvatarAsset(conversation.counterpart.avatarKey),
    listingTitle: conversation.listing.title,
    listingCover: resolveBookCover(conversation.listing.title, conversation.listing.category),
    listingPriceText: formatPrice(conversation.listing.priceCents),
    listingStatus: conversation.listing.status,
    listingStatusLabel: getStatusLabel(conversation.listing.status),
    canOpenDetail: conversation.listing.status !== 'REMOVED',
  };
}

export function canSendForConversation(
  conversation: ConversationView,
  readOnly: boolean,
): boolean {
  return !readOnly && SENDABLE_STATUSES.includes(conversation.listing.status);
}

export function getSendBlockNotice(status: ListingStatus, readOnly: boolean): string {
  if (readOnly) {
    return '账号已被封禁，仅可查看历史消息，不能发送新消息。';
  }
  return SENDABLE_STATUSES.includes(status) ? '' : '该书已不在售，无法继续发送消息';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

function parseCardSnapshot(snapshot: unknown): ReservationCardSnapshot | null {
  if (!isRecord(snapshot)) {
    return null;
  }
  const { slotStart, slotEnd, locationName, note, status } = snapshot;
  if (
    typeof slotStart !== 'string' ||
    typeof slotEnd !== 'string' ||
    typeof locationName !== 'string' ||
    (note !== null && typeof note !== 'string') ||
    typeof status !== 'string'
  ) {
    return null;
  }
  return { slotStart, slotEnd, locationName, note, status };
}

export function toChatEntryView(
  entry: ConversationEntryView,
  currentUserId: string,
  avatars: ChatAvatarContext,
): ChatEntryView {
  const isMine = entry.actorUserId === currentUserId;
  const parsedCard = entry.kind === 'RESERVATION_CARD' ? parseCardSnapshot(entry.cardSnapshot) : null;
  return {
    id: entry.id,
    kind: entry.kind,
    isMine,
    avatar: isMine ? avatars.currentUserAvatar : avatars.counterpartAvatar,
    body: entry.kind === 'TEXT' ? entry.body ?? '' : '',
    timeText: formatBeijingTime(entry.createdAt),
    card:
      entry.kind === 'RESERVATION_CARD' && parsedCard
        ? {
            slotStartText: formatBeijingTime(parsedCard.slotStart),
            slotEndText: formatBeijingTime(parsedCard.slotEnd),
            locationName: parsedCard.locationName,
            note: parsedCard.note?.trim() || '无',
            statusLabel: CARD_STATUS_LABELS[parsedCard.status] ?? parsedCard.status,
          }
        : null,
  };
}
