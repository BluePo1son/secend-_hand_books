import { describe, expect, it, vi } from 'vitest';
import type { ApiStorage } from '../miniprogram/services/api-client';
import {
  createSearchHistoryStore,
  normalizeSearchQuery,
  splitSearchTitleHighlight,
  validateSearchQuery,
} from '../miniprogram/utils/search';

function memoryStorage(): ApiStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
  };
}

describe('search query normalization and validation', () => {
  it('applies NFKC, trims, collapses whitespace and lowercases latin letters', () => {
    expect(normalizeSearchQuery('  ＡＢＣ　 线性\n  代数  ')).toBe('abc 线性 代数');
    expect(normalizeSearchQuery('  Linear   ALGEBRA ')).toBe('linear algebra');
    expect(normalizeSearchQuery('  《活着》  ')).toBe('《活着》');
  });

  it('uses English locale lowercasing to match the backend search normalization', () => {
    const localeSpy = vi.spyOn(String.prototype, 'toLocaleLowerCase');
    try {
      expect(normalizeSearchQuery('  İSTANBUL  Kelvin K  ')).toBe('i\u0307stanbul kelvin k');
      expect(localeSpy).toHaveBeenCalledWith('en');
    } finally {
      localeSpy.mockRestore();
    }
  });

  it('validates by normalized Unicode code points with a 1–30 character range', () => {
    expect(validateSearchQuery('   ')).toMatchObject({
      ok: false,
      reason: 'empty',
    });
    expect(validateSearchQuery('  高等数学  ')).toEqual({
      ok: true,
      normalized: '高等数学',
    });
    const thirtyEmoji = '📚'.repeat(30);
    expect(Array.from(thirtyEmoji)).toHaveLength(30);
    expect(thirtyEmoji.length).toBe(60);
    expect(validateSearchQuery(thirtyEmoji)).toEqual({
      ok: true,
      normalized: thirtyEmoji,
    });
    expect(validateSearchQuery('📚'.repeat(31))).toMatchObject({
      ok: false,
      reason: 'too_long',
    });
  });
});

describe('safe title keyword highlighting', () => {
  it('splits the original title into prefix, matched display text, and suffix case-insensitively', () => {
    expect(splitSearchTitleHighlight('Linear Algebra 线性代数', '  LINEAR   algebra  ')).toEqual({
      prefix: '',
      match: 'Linear Algebra',
      suffix: ' 线性代数',
    });
    expect(splitSearchTitleHighlight('高等数学（第七版）上册', '第七版')).toEqual({
      prefix: '高等数学（',
      match: '第七版',
      suffix: '）上册',
    });
  });

  it('matches normalized NFKC/composed forms while preserving the original raw substring', () => {
    expect(splitSearchTitleHighlight('  线性　代数  习题  ', '线性 代数')).toEqual({
      prefix: '  ',
      match: '线性　代数',
      suffix: '  习题  ',
    });
    expect(splitSearchTitleHighlight('Ｃafe\u0301 手册', 'CAFÉ')).toEqual({
      prefix: '',
      match: 'Ｃafe\u0301',
      suffix: ' 手册',
    });
    expect(splitSearchTitleHighlight('ﬁnance 入门', 'i')).toEqual({
      prefix: '',
      match: 'ﬁ',
      suffix: 'nance 入门',
    });
  });

  it('treats regex and markup metacharacters as literal text without building HTML', () => {
    expect(splitSearchTitleHighlight('C++ 入门 [第2版].* (修订)', '[第2版].* (修订)')).toEqual({
      prefix: 'C++ 入门 ',
      match: '[第2版].* (修订)',
      suffix: '',
    });
    expect(splitSearchTitleHighlight('正则 $^?+{}|\\ 指南', '$^?+{}|\\')).toEqual({
      prefix: '正则 ',
      match: '$^?+{}|\\',
      suffix: ' 指南',
    });
    expect(splitSearchTitleHighlight('<b>书名</b> & 注释', '<b>')).toEqual({
      prefix: '',
      match: '<b>',
      suffix: '书名</b> & 注释',
    });
  });

  it('returns null for empty or non-matching queries', () => {
    expect(splitSearchTitleHighlight('线性代数', '')).toBeNull();
    expect(splitSearchTitleHighlight('线性代数', '   ')).toBeNull();
    expect(splitSearchTitleHighlight('线性代数', '概率论')).toBeNull();
  });
});

describe('device-local search history', () => {
  it('stores normalized unique terms newest first, caps at 10, and keeps users isolated', () => {
    const storage = memoryStorage();
    const buyer = createSearchHistoryStore({ ownerId: 'buyer-1', storage });

    for (let index = 1; index <= 11; index += 1) {
      buyer.add(`  书名 ${index}  `);
    }
    expect(buyer.load()).toHaveLength(10);
    expect(buyer.load()[0]).toBe('书名 11');
    expect(buyer.load()[9]).toBe('书名 2');

    buyer.add('  书名   5 ');
    expect(buyer.load()[0]).toBe('书名 5');
    expect(buyer.load()).toHaveLength(10);
    expect(buyer.load().filter((item) => item === '书名 5')).toHaveLength(1);

    const seller = createSearchHistoryStore({ ownerId: 'seller-1', storage });
    expect(seller.load()).toEqual([]);
    expect(buyer.load()).toContain('书名 5');
  });

  it('persists across store recreation and clears only the current user', () => {
    const storage = memoryStorage();
    const first = createSearchHistoryStore({ ownerId: 'buyer-1', storage });
    first.add('线性代数');
    first.add('不存在的书');
    createSearchHistoryStore({ ownerId: 'seller-1', storage }).add('活着');

    const rebuilt = createSearchHistoryStore({ ownerId: 'buyer-1', storage });
    expect(rebuilt.load()).toEqual(['不存在的书', '线性代数']);
    rebuilt.clear();
    expect(rebuilt.load()).toEqual([]);
    expect(createSearchHistoryStore({ ownerId: 'seller-1', storage }).load()).toEqual(['活着']);
  });

  it('ignores invalid/corrupt stored values safely', () => {
    const storage = memoryStorage();
    storage.set('shuxiang.search.history.buyer-1', '{broken');
    const store = createSearchHistoryStore({ ownerId: 'buyer-1', storage });
    expect(store.load()).toEqual([]);
    expect(storage.get('shuxiang.search.history.buyer-1')).toBeNull();
    store.add('   ');
    expect(store.load()).toEqual([]);
  });
});
