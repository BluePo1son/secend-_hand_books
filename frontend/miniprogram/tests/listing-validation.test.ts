import { describe, expect, it } from 'vitest';
import {
  formatCentsForInput,
  parseYuanToCents,
  validateListingForm,
  type ListingFormValues,
} from '../miniprogram/utils/validation';

const valid: ListingFormValues = {
  category: 'TEXTBOOK',
  title: '  高等数学（第七版）上册  ',
  originalPrice: '68.00',
  price: '28.5',
  conditionLevel: 'LIKE_NEW_90',
  conditionNote: '  仅前两章有少量铅笔标注，无缺页，封面九成新。  ',
  imageKeys: ['/uploads/listings/seller-1/photo-1.jpg'],
};

describe('listing form validation', () => {
  it('trims text fields and converts yuan strings to integer cents', () => {
    const result = validateListingForm(valid);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual({});
    expect(result.input).toEqual({
      category: 'TEXTBOOK',
      title: '高等数学（第七版）上册',
      originalPriceCents: 6800,
      priceCents: 2850,
      conditionLevel: 'LIKE_NEW_90',
      conditionNote: '仅前两章有少量铅笔标注，无缺页，封面九成新。',
      imageKeys: ['/uploads/listings/seller-1/photo-1.jpg'],
    });
  });

  it('reports every required field for an empty form', () => {
    const result = validateListingForm({
      category: '',
      title: '',
      originalPrice: '',
      price: '',
      conditionLevel: '',
      conditionNote: '',
      imageKeys: [],
    });
    expect(result.ok).toBe(false);
    expect(Object.keys(result.errors).sort()).toEqual(
      [
        'category',
        'conditionLevel',
        'conditionNote',
        'imageKeys',
        'originalPrice',
        'price',
        'title',
      ].sort(),
    );
    expect(result.input).toBeNull();
  });

  it('requires 1–4 real photos and ignores blank keys', () => {
    expect(validateListingForm({ ...valid, imageKeys: [] }).errors.imageKeys).toContain('至少上传 1 张');
    expect(validateListingForm({ ...valid, imageKeys: ['', '  '] }).errors.imageKeys).toBeTruthy();
    expect(
      validateListingForm({
        ...valid,
        imageKeys: ['a', 'b', 'c', 'd', 'e'],
      }).errors.imageKeys,
    ).toContain('最多上传 4 张');
    expect(
      validateListingForm({ ...valid, imageKeys: ['', '/uploads/listings/seller-1/a.jpg'] }).ok,
    ).toBe(true);
  });

  it('rejects whitespace-only and overlong text', () => {
    expect(validateListingForm({ ...valid, title: '   ' }).errors.title).toBeTruthy();
    expect(validateListingForm({ ...valid, title: '书'.repeat(41) }).errors.title).toBeTruthy();
    expect(validateListingForm({ ...valid, conditionNote: '  短说明   ' }).errors.conditionNote).toBeTruthy();
    expect(
      validateListingForm({ ...valid, conditionNote: '书'.repeat(301) }).errors.conditionNote,
    ).toBeTruthy();
  });

  it('rejects malformed or out-of-range amounts and prices above original price', () => {
    for (const bad of ['', '0', '0.00', '12.345', '10000', '-1', '12.', 'abc', '1e3']) {
      expect(parseYuanToCents(bad), bad).toBeNull();
    }
    expect(parseYuanToCents('0.01')).toBe(1);
    expect(parseYuanToCents('9999.99')).toBe(999999);
    expect(parseYuanToCents(' 12.30 ')).toBe(1230);
    expect(validateListingForm({ ...valid, price: '68.01' }).errors.price).toBe(
      '二手价不能高于原价',
    );
    expect(validateListingForm({ ...valid, price: '68.00' }).ok).toBe(true);
  });

  it('round-trips integer cents into editable two-decimal input strings', () => {
    expect(formatCentsForInput(6800)).toBe('68.00');
    expect(formatCentsForInput(2850)).toBe('28.50');
    expect(formatCentsForInput(5)).toBe('0.05');
  });
});
