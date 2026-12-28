import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CATEGORIES,
  CONDITIONS,
  categoryLabel,
  conditionLabel,
  discountText,
  escapeHtml,
  formatPrice,
  imageUrlFor,
  parsePriceToCents,
  validateListingInput,
} from '../demo/core.js';

test('formats integer cents as yuan with two decimals', () => {
  assert.equal(formatPrice(2800), '¥28.00');
  assert.equal(formatPrice(1), '¥0.01');
  assert.equal(formatPrice(-5), '¥0.00');
});

test('calculates one-decimal discount labels', () => {
  assert.equal(discountText(2800, 6800), '4.1折');
  assert.equal(discountText(6800, 6800), '原价出让');
  assert.equal(discountText(6800, 5000), '');
});

test('parses yuan text to integer cents without float drift', () => {
  assert.equal(parsePriceToCents('28'), 2800);
  assert.equal(parsePriceToCents('28.5'), 2850);
  assert.equal(parsePriceToCents('28.56'), 2856);
  assert.equal(parsePriceToCents('0.01'), 1);
  assert.equal(parsePriceToCents('0'), null);
  assert.equal(parsePriceToCents('1.234'), null);
  assert.equal(parsePriceToCents('abc'), null);
});

test('maps category and condition keys to Chinese labels', () => {
  assert.equal(categoryLabel('TEXTBOOK'), '教材课本');
  assert.equal(conditionLabel('LIKE_NEW_90'), '九成新');
  assert.equal(categoryLabel('UNKNOWN'), '其他');
  assert.equal(conditionLabel('UNKNOWN'), '其他');
  assert.equal(CATEGORIES.length, 4);
  assert.equal(CONDITIONS.length, 5);
});

test('normalizes safe upload paths and rejects foreign URLs', () => {
  assert.equal(imageUrlFor('/uploads/listings/a.jpg'), '/uploads/listings/a.jpg');
  assert.equal(imageUrlFor('uploads/listings/a.jpg'), '/uploads/listings/a.jpg');
  assert.equal(imageUrlFor('https://evil.example/x.jpg'), '');
  assert.equal(imageUrlFor('javascript:alert(1)'), '');
  assert.equal(imageUrlFor(null), '');
});

test('escapes HTML special characters', () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="alert('x')">`),
    '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;',
  );
  assert.equal(escapeHtml('&'), '&amp;');
});

test('validates create-listing draft and builds integer payload', () => {
  const invalid = validateListingInput({
    title: '   ',
    category: 'UNKNOWN',
    originalPriceCents: 0,
    priceCents: null,
    conditionLevel: 'UNKNOWN',
    conditionNote: '太短',
    imageKeys: [],
  });
  assert.deepEqual(Object.keys(invalid.errors).sort(), [
    'category',
    'conditionLevel',
    'conditionNote',
    'imageKeys',
    'originalPriceCents',
    'priceCents',
    'title',
  ]);
  assert.equal(invalid.ok, false);

  const valid = validateListingInput({
    title: '  线性代数  ',
    category: 'TEXTBOOK',
    originalPriceCents: 4500,
    priceCents: 1880,
    conditionLevel: 'GOOD_70',
    conditionNote: '封面有轻微磨损，无缺页，少量笔记。',
    imageKeys: ['/uploads/listings/u/a.jpg'],
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.errors, {});
  assert.equal(valid.payload.title, '线性代数');
  assert.equal(valid.payload.priceCents, 1880);
  assert.deepEqual(valid.payload.imageKeys, ['/uploads/listings/u/a.jpg']);
});
