import { normalizeTitleForSearch } from './title-search';

describe('normalizeTitleForSearch', () => {
  it('trims, collapses whitespace, applies NFKC, and lowercases Latin letters', () => {
    expect(normalizeTitleForSearch('  Ｌｉｎｅａｒ   Algebra\tPart 1  ')).toBe('linear algebra part 1');
  });

  it('keeps Chinese characters intact', () => {
    expect(normalizeTitleForSearch('高等数学（第七版）上册')).toBe('高等数学(第七版)上册');
  });
});

