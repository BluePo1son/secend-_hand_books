import type { ListingCategory } from '../services/api';

export interface BookCoverRule {
  /** 用于命中的书名关键词（已去除括号版次与空格）。 */
  readonly match: string;
  /** 本地真实书封资源（3:4，480×640）。 */
  readonly src: string;
}

/**
 * 已内置真实封面的书目。
 * 书名会先经 normalizeCoverTitle 规范化（去空格、去括号版次、转小写）再按顺序匹配，
 * 因此「高等数学（第七版）上册」「概率论与数理统计（第五版）」等带版次的书名均能命中。
 */
export const BOOK_COVER_RULES: readonly BookCoverRule[] = [
  { match: '高等数学', src: '/assets/covers/real_gaoshu.jpg' },
  { match: '概率论与数理统计', src: '/assets/covers/real_gailv.jpg' },
  { match: '线性代数', src: '/assets/covers/real_xianxing.jpg' },
  { match: '考研英语', src: '/assets/covers/real_kaoyan.jpg' },
  { match: '大学英语四级', src: '/assets/covers/real_cet4.jpg' },
  { match: '活着', src: '/assets/covers/real_huozhe.jpg' },
  { match: '百年孤独', src: '/assets/covers/real_bainian.jpg' },
  { match: '现代汉语词典', src: '/assets/covers/real_hanyu.jpg' },
  { match: '牛津高阶', src: '/assets/covers/real_niujin.jpg' },
  { match: '大学物理', src: '/assets/covers/real_wuli.jpg' },
];

/** 书名未命中内置封面时的同类替代真实封面（测试期兜底，避免空白或生成图）。 */
export const CATEGORY_FALLBACK_COVERS: Record<ListingCategory, string> = {
  TEXTBOOK: '/assets/covers/real_gaoshu.jpg',
  EXAM_PREP: '/assets/covers/real_kaoyan.jpg',
  LITERATURE: '/assets/covers/real_huozhe.jpg',
  REFERENCE: '/assets/covers/real_hanyu.jpg',
};

export function normalizeCoverTitle(title: string): string {
  return String(title ?? '')
    .replace(/[(（【[].*?[）)】\]]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * 解析书目封面：优先按书名命中真实书封，其次按分类回退到同类真实书封。
 * 同一书名在任何页面得到同一张图。
 */
export function resolveBookCover(title: string, category: string): string {
  const normalized = normalizeCoverTitle(title);
  if (normalized) {
    const matched = BOOK_COVER_RULES.find((rule) => normalized.indexOf(rule.match) !== -1);
    if (matched) {
      return matched.src;
    }
  }
  return CATEGORY_FALLBACK_COVERS[category as ListingCategory] ?? CATEGORY_FALLBACK_COVERS.TEXTBOOK;
}
