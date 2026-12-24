import type { RouteQuery } from '../router';

export const MAX_URL_PAGES = 20;

export function parseEnumParam<T extends string>(
  query: RouteQuery,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = query[key];
  return value !== undefined && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function parsePageCount(query: RouteQuery, maxPages = MAX_URL_PAGES): number {
  const raw = query.pages;
  if (raw === undefined || !/^\d{1,3}$/.test(raw)) {
    return 1;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return 1;
  }
  return Math.min(parsed, maxPages);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function parseUuidParam(query: RouteQuery, key = 'id'): string | null {
  const value = query[key]?.trim().toLowerCase();
  return value && UUID_PATTERN.test(value) ? value : null;
}
