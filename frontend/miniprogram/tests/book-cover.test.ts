import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BOOK_COVER_RULES,
  CATEGORY_FALLBACK_COVERS,
  normalizeCoverTitle,
  resolveBookCover,
} from '../miniprogram/utils/book-cover';

const root = join(__dirname, '..', 'miniprogram');

describe('book cover resolution', () => {
  it('normalizes edition brackets, whitespace and letter case', () => {
    expect(normalizeCoverTitle(' 高等数学（第七版）上册 ')).toBe('高等数学上册');
    expect(normalizeCoverTitle('牛津高阶英汉双解词典(第10版)')).toBe('牛津高阶英汉双解词典');
    expect(normalizeCoverTitle('Linear Algebra 线性代数')).toBe('linearalgebra线性代数');
  });

  it('matches each seeded title to its real cover asset', () => {
    const cases: Array<[string, string]> = [
      ['高等数学（第七版）上册', '/assets/covers/real_gaoshu.jpg'],
      ['概率论与数理统计（第五版）', '/assets/covers/real_gailv.jpg'],
      ['线性代数（第六版）', '/assets/covers/real_xianxing.jpg'],
      ['考研英语一历年真题解析（2026版）', '/assets/covers/real_kaoyan.jpg'],
      ['大学英语四级真题与高频词汇', '/assets/covers/real_cet4.jpg'],
      ['活着', '/assets/covers/real_huozhe.jpg'],
      ['百年孤独', '/assets/covers/real_bainian.jpg'],
      ['现代汉语词典（第7版）', '/assets/covers/real_hanyu.jpg'],
      ['牛津高阶英汉双解词典（第10版）', '/assets/covers/real_niujin.jpg'],
      ['大学物理实验教程', '/assets/covers/real_wuli.jpg'],
    ];
    for (const [title, expected] of cases) {
      expect(resolveBookCover(title, 'TEXTBOOK')).toBe(expected);
    }
  });

  it('falls back to a real cover of the same category for unknown titles', () => {
    expect(resolveBookCover('数据结构与算法', 'TEXTBOOK')).toBe(CATEGORY_FALLBACK_COVERS.TEXTBOOK);
    expect(resolveBookCover('雅思真题', 'EXAM_PREP')).toBe('/assets/covers/real_kaoyan.jpg');
    expect(resolveBookCover('围城', 'LITERATURE')).toBe('/assets/covers/real_huozhe.jpg');
    expect(resolveBookCover('新华字典', 'REFERENCE')).toBe('/assets/covers/real_hanyu.jpg');
    expect(resolveBookCover('', 'TEXTBOOK')).toBe('/assets/covers/real_gaoshu.jpg');
    expect(resolveBookCover('随便一本书', 'UNKNOWN')).toBe('/assets/covers/real_gaoshu.jpg');
  });

  it('every configured cover points to an existing local asset without remote URLs', () => {
    const sources = [...BOOK_COVER_RULES.map((rule) => rule.src), ...Object.values(CATEGORY_FALLBACK_COVERS)];
    for (const src of sources) {
      expect(src.startsWith('/assets/covers/real_'), src).toBe(true);
      expect(existsSync(join(root, src)), src).toBe(true);
    }
  });
});
