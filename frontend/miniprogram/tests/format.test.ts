import { describe, expect, it } from 'vitest';
import type { Listing } from '../miniprogram/services/api';
import {
  formatBeijingTime,
  formatPrice,
  getAvatarAsset,
  getCategoryMeta,
  getConditionMeta,
  getPriceView,
  getStatusLabel,
  getVerificationLabel,
  toListingCardView,
} from '../miniprogram/utils/format';

const listing: Listing = {
  id: 'a0000001-0000-4000-8000-000000000001',
  category: 'TEXTBOOK',
  title: '高等数学（第七版）上册',
  author: '同济大学数学系',
  originalPriceCents: 6800,
  priceCents: 2800,
  conditionLevel: 'LIKE_NEW_90',
  conditionNote: '仅前两章有少量铅笔标注，无缺页，封面九成新。',
  status: 'ON_SALE',
  firstPublishedAt: '2026-12-22T05:00:00.000Z',
  createdAt: '2026-12-22T06:00:00.000Z',
  updatedAt: '2026-12-22T06:00:00.000Z',
  coverPlaceholder: 'cover_textbook',
  seller: {
    id: 'seller-1',
    nickname: '林同学',
    avatarKey: 'avatar_leaf',
    verified: true,
    completedDeals: 0,
  },
};

describe('display formatting', () => {
  it('formats integer cents as two-decimal yuan without floating point math', () => {
    expect(formatPrice(4500)).toBe('¥45.00');
    expect(formatPrice(1)).toBe('¥0.01');
    expect(formatPrice(999999)).toBe('¥9999.99');
  });

  it('shows a struck original price and one-decimal discount only below original price', () => {
    expect(getPriceView(4500, 12000)).toEqual({
      priceText: '¥45.00',
      originalText: '¥120.00',
      originalStruck: true,
      discountText: '3.8折',
      belowOriginal: true,
    });
    expect(getPriceView(2800, 6800).discountText).toBe('4.1折');
  });

  it('labels equal prices as original-price sale without strike-through or discount', () => {
    expect(getPriceView(4500, 4500)).toEqual({
      priceText: '¥45.00',
      originalText: '¥45.00',
      originalStruck: false,
      discountText: '原价出让',
      belowOriginal: false,
    });
  });

  it('formats ISO timestamps in Beijing time across day boundaries', () => {
    expect(formatBeijingTime('2026-12-22T05:00:00.000Z')).toBe('2026-12-22 13:00');
    expect(formatBeijingTime('2026-12-31T16:30:00.000Z')).toBe('2027-01-01 00:30');
    expect(formatBeijingTime(null)).toBe('—');
  });

  it('maps all API enums to stable Chinese labels', () => {
    expect(getCategoryMeta('EXAM_PREP')).toMatchObject({
      label: '考研考证',
      cover: '/assets/covers/cover_exam_prep.png',
    });
    expect(getConditionMeta('FAIR_60_OR_BELOW')).toMatchObject({
      label: '六成新及以下',
      icon: '/assets/conditions/fair_60_or_below.png',
    });
    expect(getStatusLabel('DELISTED')).toBe('已下架（主动下架）');
    expect(getStatusLabel('FORCE_DELISTED')).toBe('已下架（运营强制）');
    expect(getStatusLabel('REMOVED')).toBe('已移除');
    expect(getVerificationLabel('REJECTED')).toBe('未通过');
  });

  it('maps placeholder keys to local assets and falls back for unknown avatars', () => {
    expect(getAvatarAsset('avatar_sun')).toBe('/assets/avatars/avatar_sun.png');
    expect(getAvatarAsset('unknown')).toBe('/assets/avatars/avatar_default.png');
  });

  it('builds a card view model from real listing fields', () => {
    expect(toListingCardView(listing)).toMatchObject({
      id: listing.id,
      title: listing.title,
      cover: '/assets/covers/cover_textbook.png',
      conditionLabel: '九成新',
      conditionIcon: '/assets/conditions/like_new_90.png',
      priceText: '¥28.00',
      originalText: '¥68.00',
      originalStruck: true,
      discountText: '4.1折',
      sellerName: '林同学',
      sellerAvatar: '/assets/avatars/avatar_leaf.png',
      sellerVerified: true,
    });
  });
});
