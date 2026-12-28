import { describe, expect, it } from 'vitest';
import type { ReservationView } from '../miniprogram/services/api';
import { ApiError } from '../miniprogram/services/api-client';
import {
  BOOKING_SAFETY_NOTICE,
  enabledLocations,
  formatReservationError,
  formatReservationSlotRange,
  groupBookingSlots,
  toReservationViewItem,
  validateReservationForm,
  validateReservationNote,
  validateReservationReason,
} from '../miniprogram/utils/reservation';

const baseReservation: ReservationView = {
  id: 'reservation-1',
  listingId: 'listing-1',
  buyerId: 'buyer-1',
  sellerId: 'seller-1',
  status: 'PENDING_CONFIRMATION',
  slotStart: '2026-12-24T11:00:00.000Z',
  slotEnd: '2026-12-24T11:30:00.000Z',
  locationId: 'location-1',
  locationNameSnapshot: '图书馆门口',
  note: '请带上上册',
  confirmationDeadline: '2026-12-24T11:00:00.000Z',
  respondedAt: null,
  completedAt: null,
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  rejectReason: null,
  isOverdue: false,
  createdAt: '2026-12-23T06:00:00.000Z',
  updatedAt: '2026-12-23T06:00:00.000Z',
  listing: {
    id: 'listing-1',
    title: '高等数学（第七版）上册',
    priceCents: 2800,
    status: 'RESERVATION_PENDING',
    coverPlaceholder: 'cover_textbook',
  },
  counterpart: { id: 'buyer-1', nickname: '陈同学', avatarKey: 'avatar_sun' },
  conversationId: 'conversation-1',
  canEnterConversation: true,
  actions: { canAccept: false, canReject: false, canCancel: true, canComplete: false },
};

describe('M4A reservation domain helpers', () => {
  it('groups only server-returned slots by Asia/Shanghai date and keeps server end times', () => {
    const groups = groupBookingSlots([
      { start: '2026-12-23T14:30:00.000Z', end: '2026-12-23T15:00:00.000Z' },
      { start: '2026-12-23T15:00:00.000Z', end: '2026-12-23T15:30:00.000Z' },
    ]);
    expect(groups).toEqual([
      {
        dateKey: '2026-12-23',
        dateLabel: '12-23',
        weekdayLabel: '周三',
        slots: [
          {
            start: '2026-12-23T14:30:00.000Z',
            end: '2026-12-23T15:00:00.000Z',
            startText: '22:30',
            endText: '23:00',
            rangeText: '22:30–23:00',
          },
          {
            start: '2026-12-23T15:00:00.000Z',
            end: '2026-12-23T15:30:00.000Z',
            startText: '23:00',
            endText: '23:30',
            rangeText: '23:00–23:30',
          },
        ],
      },
    ]);
    expect(formatReservationSlotRange(baseReservation.slotStart, baseReservation.slotEnd)).toBe(
      '2026-12-24 19:00–19:30',
    );
    expect(BOOKING_SAFETY_NOTICE).toBe(
      '请在校内公共地点当面验书；确认书况无误后再付款。平台不收取任何费用，请勿提前转账或支付定金。',
    );
  });

  it('validates Unicode note/reason lengths and only accepts server-provided slot/location values', () => {
    expect(validateReservationNote(`  ${'📚'.repeat(100)}  `)).toMatchObject({ ok: true, length: 100 });
    expect(validateReservationNote('📚'.repeat(101))).toMatchObject({ ok: false, message: '备注最多 100 个字符' });
    expect(validateReservationReason('   ')).toMatchObject({ ok: true, reason: '', length: 0 });
    expect(validateReservationReason('因'.repeat(101))).toMatchObject({ ok: false });
    const valid = validateReservationForm({
      slotStart: 'slot-a',
      availableSlotStarts: ['slot-a'],
      locationId: 'loc-1',
      availableLocationIds: ['loc-1'],
      note: '  请带上册  ',
    });
    expect(valid).toEqual({
      ok: true,
      payload: { slotStart: 'slot-a', locationId: 'loc-1', note: '请带上册' },
    });
    expect(
      validateReservationForm({
        slotStart: 'invented-slot',
        availableSlotStarts: ['slot-a'],
        locationId: 'loc-1',
        availableLocationIds: ['loc-1'],
        note: '',
      }),
    ).toMatchObject({ ok: false, field: 'slot' });
    expect(
      validateReservationForm({
        slotStart: 'slot-a',
        availableSlotStarts: ['slot-a'],
        locationId: 'disabled-loc',
        availableLocationIds: ['loc-1'],
        note: '',
      }),
    ).toMatchObject({ ok: false, field: 'location' });
    expect(
      enabledLocations([
        { id: 'a', name: 'A', enabled: true, sortOrder: 1 },
        { id: 'b', name: 'B', enabled: false, sortOrder: 2 },
      ]).map((item) => item.id),
    ).toEqual(['a']);
  });

  it('uses server isOverdue/actions/reasons without deriving overdue locally', () => {
    const overdue = toReservationViewItem({
      ...baseReservation,
      status: 'CONFIRMED',
      listing: { ...baseReservation.listing, status: 'RESERVED' },
      isOverdue: true,
      actions: { canAccept: false, canReject: false, canCancel: true, canComplete: true },
    });
    expect(overdue).toMatchObject({
      statusLabel: '待交易',
      isOverdue: true,
      overdueText: '已超过约定时间，待确认结果',
      canComplete: true,
      canCancel: true,
      conversationId: 'conversation-1',
      slotRangeText: '2026-12-24 19:00–19:30',
      listingPriceText: '¥28.00',
    });
    const notOverdueByServer = toReservationViewItem({
      ...baseReservation,
      status: 'CONFIRMED',
      slotEnd: '2020-01-01T00:00:00.000Z',
      isOverdue: false,
    });
    expect(notOverdueByServer.overdueText).toBe('');
    const rejected = toReservationViewItem({
      ...baseReservation,
      status: 'REJECTED',
      rejectReason: '时间不合适',
      actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false },
    });
    expect(rejected).toMatchObject({ statusLabel: '已拒绝', reasonLabel: '拒绝原因', reasonText: '时间不合适' });
    const platformCancelled = toReservationViewItem({
      ...baseReservation,
      status: 'CANCELLED',
      cancelledBy: 'PLATFORM',
      cancelReason: '平台处置',
    });
    expect(platformCancelled.statusLabel).toBe('已取消（平台处置）');
  });

  it('exposes the platform cover separately from the seller cover for runtime fallback', () => {
    const sellerCover = toReservationViewItem({
      ...baseReservation,
      listing: {
        ...baseReservation.listing,
        coverSource: 'SELLER',
        coverImageKey: '/uploads/listings/seller-1/a.jpg',
      },
    });
    expect(sellerCover).toMatchObject({
      listingCover: 'http://127.0.0.1:3000/uploads/listings/seller-1/a.jpg',
      listingFallbackCover: '/assets/covers/real_gaoshu.jpg',
    });
  });

  it('maps reservation error codes and keeps requestId visible', () => {
    const conflict = new ApiError('conflict', 409, 'RESERVATION_CONFLICT', 'req-res-1');
    expect(formatReservationError(conflict)).toBe('手慢了，该书已被预约（参考编号：req-res-1）');
    expect(formatReservationError(new ApiError('x', 422, 'SLOT_NOT_BOOKABLE'))).toContain('时段已不可预约');
    expect(formatReservationError(new ApiError('x', 503, 'CONTENT_SECURITY_UNAVAILABLE'))).toContain('内容安全');
    expect(formatReservationError(new ApiError('x', 422, 'REASON_TOO_LONG'))).toContain('最多 100');
  });
});
