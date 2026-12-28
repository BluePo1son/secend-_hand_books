import { describe, expect, it } from 'vitest';
import type { ConversationEntryView, ConversationView } from '../miniprogram/services/api';
import {
  canSendForConversation,
  formatConversationTime,
  getSendBlockNotice,
  toChatEntryView,
  toConversationHeaderView,
  toConversationItemView,
} from '../miniprogram/utils/chat';

const conversation: ConversationView = {
  id: 'conversation-1',
  listingId: 'listing-1',
  buyerId: 'buyer-1',
  sellerId: 'seller-1',
  isDraft: false,
  lastEntryId: '3',
  lastEntryAt: '2026-12-23T02:00:00.000Z',
  lastEntryKind: 'TEXT',
  lastEntryPreview: '好的，今晚七点方便吗？',
  unreadCount: 1,
  listing: {
    id: 'listing-1',
    title: '高等数学（第七版）上册',
    priceCents: 2800,
    status: 'ON_SALE',
    category: 'TEXTBOOK',
    coverPlaceholder: 'cover_textbook',
  },
  counterpart: {
    id: 'seller-1',
    nickname: '林同学',
    avatarKey: 'avatar_leaf',
  },
};

describe('conversation and chat view models', () => {
  it('maps a conversation list item from real API fields', () => {
    const now = new Date('2026-12-23T02:30:00.000Z');
    expect(toConversationItemView(conversation, now)).toMatchObject({
      id: 'conversation-1',
      counterpartName: '林同学',
      counterpartAvatar: '/assets/avatars/avatar_leaf.png',
      listingTitle: '高等数学（第七版）上册',
      listingCover: '/assets/covers/real_gaoshu.jpg',
      listingPriceText: '¥28.00',
      listingStatusLabel: '在售',
      preview: '好的，今晚七点方便吗？',
      timeText: '10:00',
      unreadCount: 1,
      unreadText: '1',
      hasUnread: true,
    });
    expect(toConversationItemView({ ...conversation, unreadCount: 0 }, now)).toMatchObject({
      unreadCount: 0,
      hasUnread: false,
    });
    expect(toConversationItemView({ ...conversation, unreadCount: 120 }, now).unreadText).toBe('99+');
  });

  it('formats conversation list time relatively in Beijing time', () => {
    const now = new Date('2026-12-23T02:30:00.000Z'); // 北京时间 2026-12-23 10:30
    expect(formatConversationTime('2026-12-23T02:00:00.000Z', now)).toBe('10:00');
    expect(formatConversationTime('2026-12-22T15:00:00.000Z', now)).toBe('昨天');
    expect(formatConversationTime('2026-12-01T02:00:00.000Z', now)).toBe('12-01');
    expect(formatConversationTime('2025-12-23T02:00:00.000Z', now)).toBe('2025-12-23');
    expect(formatConversationTime(null, now)).toBe('—');
    expect(formatConversationTime('not-a-date', now)).toBe('—');
  });

  it('maps header info and send availability from listing status and account read-only state', () => {
    expect(toConversationHeaderView(conversation)).toMatchObject({
      id: 'conversation-1',
      counterpartName: '林同学',
      listingTitle: '高等数学（第七版）上册',
      listingPriceText: '¥28.00',
      listingStatusLabel: '在售',
      canOpenDetail: true,
    });
    expect(canSendForConversation(conversation, false)).toBe(true);
    expect(canSendForConversation(conversation, true)).toBe(false);
    expect(getSendBlockNotice('ON_SALE', false)).toBe('');
    expect(getSendBlockNotice('ON_SALE', true)).toContain('封禁');
    for (const status of ['DELISTED', 'SOLD', 'FORCE_DELISTED', 'REMOVED'] as const) {
      expect(canSendForConversation({ ...conversation, listing: { ...conversation.listing, status } }, false)).toBe(false);
      expect(getSendBlockNotice(status, false)).toBe('该书已不在售，无法继续发送消息');
    }
    expect(toConversationHeaderView({ ...conversation, listing: { ...conversation.listing, status: 'REMOVED' } }).canOpenDetail).toBe(false);
    expect(toConversationHeaderView({ ...conversation, listing: { ...conversation.listing, status: 'FORCE_DELISTED' } }).canOpenDetail).toBe(false);
    const sellerCover = {
      ...conversation,
      listing: {
        ...conversation.listing,
        coverSource: 'SELLER' as const,
        coverImageKey: '/uploads/listings/seller-1/a.jpg',
      },
    };
    expect(toConversationHeaderView(sellerCover)).toMatchObject({
      listingCover: 'http://127.0.0.1:3000/uploads/listings/seller-1/a.jpg',
      listingFallbackCover: '/assets/covers/real_gaoshu.jpg',
    });
    expect(toConversationItemView(sellerCover, new Date('2026-12-23T02:30:00.000Z'))).toMatchObject({
      listingCover: 'http://127.0.0.1:3000/uploads/listings/seller-1/a.jpg',
      listingFallbackCover: '/assets/covers/real_gaoshu.jpg',
    });
  });

  it('maps text entries with mine/other alignment and Beijing timestamps', () => {
    const avatars = {
      currentUserAvatar: '/assets/avatars/avatar_sun.png',
      counterpartAvatar: '/assets/avatars/avatar_leaf.png',
    };
    const entry: ConversationEntryView = {
      id: '12',
      kind: 'TEXT',
      actorUserId: 'buyer-1',
      body: '同学你好，这本书还在吗？',
      clientMessageId: 'client-1',
      reservationId: null,
      cardSnapshot: null,
      createdAt: '2026-12-23T02:00:00.000Z',
    };
    expect(toChatEntryView(entry, 'buyer-1', avatars)).toEqual({
      id: '12',
      kind: 'TEXT',
      isMine: true,
      avatar: '/assets/avatars/avatar_sun.png',
      body: '同学你好，这本书还在吗？',
      timeText: '2026-12-23 10:00',
      card: null,
    });
    expect(toChatEntryView(entry, 'seller-1', avatars)).toMatchObject({
      isMine: false,
      avatar: '/assets/avatars/avatar_leaf.png',
    });
  });

  it('maps a server reservation card entry as a read-only centered card view', () => {
    const avatars = {
      currentUserAvatar: '/assets/avatars/avatar_sun.png',
      counterpartAvatar: '/assets/avatars/avatar_leaf.png',
    };
    const entry: ConversationEntryView = {
      id: '13',
      kind: 'RESERVATION_CARD',
      actorUserId: 'buyer-1',
      body: null,
      clientMessageId: null,
      reservationId: 'reservation-1',
      cardSnapshot: {
        slotStart: '2026-12-24T11:00:00.000Z',
        slotEnd: '2026-12-24T11:30:00.000Z',
        locationName: '图书馆门口',
        note: '当面验书',
        status: 'PENDING_CONFIRMATION',
      },
      createdAt: '2026-12-23T02:05:00.000Z',
    };
    expect(toChatEntryView(entry, 'buyer-1', avatars)).toMatchObject({
      id: '13',
      kind: 'RESERVATION_CARD',
      isMine: true,
      avatar: '/assets/avatars/avatar_sun.png',
      body: '',
      card: {
        slotStartText: '2026-12-24 19:00',
        slotEndText: '2026-12-24 19:30',
        locationName: '图书馆门口',
        note: '当面验书',
        statusLabel: '待确认',
      },
    });
    expect(toChatEntryView({ ...entry, cardSnapshot: null }, 'buyer-1', avatars).card).toBeNull();
  });
});
