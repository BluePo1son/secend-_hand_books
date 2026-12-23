import type { ApiStorage } from '../services/api-client';

export const SEARCH_HISTORY_KEY_PREFIX = 'shuxiang.search.history.';
const MAX_HISTORY_ITEMS = 10;

export function normalizeSearchQuery(raw: string): string {
  return raw.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en');
}

export interface SearchTitleHighlight {
  prefix: string;
  match: string;
  suffix: string;
}

/**
 * Finds the raw title substring whose normalized form matches the normalized query.
 * Works on Unicode code-point slices instead of regex/HTML so punctuation and markup
 * characters are always treated literally. Prefers a shortest exact normalized match;
 * when a query only matches inside an NFKC expansion (e.g. "i" in "ﬁ"), highlights
 * the whole raw source substring.
 */
export function splitSearchTitleHighlight(
  rawTitle: string,
  rawQuery: string,
): SearchTitleHighlight | null {
  const query = normalizeSearchQuery(rawQuery);
  if (!query) {
    return null;
  }
  if (!normalizeSearchQuery(rawTitle).includes(query)) {
    return null;
  }
  const chars = Array.from(rawTitle);
  let exactBest: { start: number; end: number } | null = null;
  let containingBest: { start: number; end: number } | null = null;
  for (let start = 0; start < chars.length; start += 1) {
    for (let end = start + 1; end <= chars.length; end += 1) {
      const length = end - start;
      if (exactBest && length >= exactBest.end - exactBest.start) {
        break;
      }
      const normalized = normalizeSearchQuery(chars.slice(start, end).join(''));
      if (!normalized) {
        continue;
      }
      if (normalized === query) {
        exactBest = { start, end };
        break;
      }
      if (
        !exactBest &&
        normalized.includes(query) &&
        (!containingBest || length < containingBest.end - containingBest.start)
      ) {
        containingBest = { start, end };
      }
    }
  }
  const best = exactBest ?? containingBest;
  if (!best) {
    return null;
  }
  return {
    prefix: chars.slice(0, best.start).join(''),
    match: chars.slice(best.start, best.end).join(''),
    suffix: chars.slice(best.end).join(''),
  };
}

export type SearchQueryValidation =
  | { ok: true; normalized: string }
  | { ok: false; reason: 'empty' | 'too_long'; message: string };

export function validateSearchQuery(raw: string): SearchQueryValidation {
  const normalized = normalizeSearchQuery(raw);
  const length = Array.from(normalized).length;
  if (length === 0) {
    return { ok: false, reason: 'empty', message: '请输入书名关键词' };
  }
  if (length > 30) {
    return { ok: false, reason: 'too_long', message: '书名关键词最多 30 个字符' };
  }
  return { ok: true, normalized };
}

export function searchHistoryStorageKey(ownerId: string): string {
  return `${SEARCH_HISTORY_KEY_PREFIX}${encodeURIComponent(ownerId)}`;
}

export interface SearchHistoryStore {
  load(): string[];
  add(raw: string): string[];
  clear(): void;
}

export function createSearchHistoryStore(options: {
  ownerId: string;
  storage: ApiStorage;
}): SearchHistoryStore {
  const key = searchHistoryStorageKey(options.ownerId);

  function load(): string[] {
    const raw = options.storage.get(key);
    if (!raw) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        options.storage.remove(key);
        return [];
      }
      const unique: string[] = [];
      for (const item of parsed) {
        if (typeof item !== 'string') {
          continue;
        }
        const normalized = normalizeSearchQuery(item);
        if (
          normalized &&
          Array.from(normalized).length <= 30 &&
          !unique.includes(normalized)
        ) {
          unique.push(normalized);
        }
      }
      return unique.slice(0, MAX_HISTORY_ITEMS);
    } catch {
      options.storage.remove(key);
      return [];
    }
  }

  function save(items: string[]): void {
    if (items.length === 0) {
      options.storage.remove(key);
    } else {
      options.storage.set(key, JSON.stringify(items));
    }
  }

  return {
    load,

    add(raw) {
      const normalized = normalizeSearchQuery(raw);
      if (!normalized || Array.from(normalized).length > 30) {
        return load();
      }
      const next = [normalized, ...load().filter((item) => item !== normalized)].slice(
        0,
        MAX_HISTORY_ITEMS,
      );
      save(next);
      return next;
    },

    clear() {
      options.storage.remove(key);
    },
  };
}
