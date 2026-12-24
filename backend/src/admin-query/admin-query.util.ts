import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import { decodeTimeIdCursor, encodeTimeIdCursor } from '../common/cursor';

export const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_OVERVIEW_DAYS = 90;
export const MAX_EXPORT_DAYS = 31;
export const MAX_EXPORT_ROWS = 5000;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses a Shanghai (UTC+8, no DST) calendar day into the UTC instant of its 00:00:00+08:00 boundary. */
export function parseShanghaiDay(value: string, field: string): Date {
  const match = DATE_RE.exec(value);
  if (!match) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: `${field} 日期格式必须为 YYYY-MM-DD`,
    });
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMidnight = Date.UTC(year, month - 1, day);
  const check = new Date(utcMidnight);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: `${field} 不是有效日期`,
    });
  }
  return new Date(utcMidnight - SHANGHAI_OFFSET_MS);
}

/** Formats a UTC instant as its Shanghai calendar day key (YYYY-MM-DD). */
export function shanghaiDayKey(date: Date): string {
  return new Date(date.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

/** Builds a half-open [gte, lt) filter for Shanghai natural days; `to` is inclusive of the whole day. */
export function dayRange(from?: string, to?: string): { gte?: Date; lt?: Date } | undefined {
  const start = from ? parseShanghaiDay(from, 'from') : undefined;
  const endStart = to ? parseShanghaiDay(to, 'to') : undefined;
  if (start && endStart && start.getTime() > endStart.getTime()) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'from 不能晚于 to',
    });
  }
  if (!start && !endStart) {
    return undefined;
  }
  return {
    ...(start ? { gte: start } : {}),
    ...(endStart ? { lt: new Date(endStart.getTime() + DAY_MS) } : {}),
  };
}

export interface ResolvedDayRange {
  from: string;
  to: string;
  start: Date;
  endExclusive: Date;
  days: number;
}

function resolveBoundedRange(from: string, to: string): ResolvedDayRange {
  const start = parseShanghaiDay(from, 'from');
  const toStart = parseShanghaiDay(to, 'to');
  if (start.getTime() > toStart.getTime()) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'from 不能晚于 to',
    });
  }
  const endExclusive = new Date(toStart.getTime() + DAY_MS);
  const days = Math.round((endExclusive.getTime() - start.getTime()) / DAY_MS);
  return { from, to, start, endExclusive, days };
}

/** Overview defaults to the last 7 Shanghai days ending today; max span is 90 days. */
export function resolveOverviewRange(
  from?: string,
  to?: string,
  now: Date = new Date(),
): ResolvedDayRange {
  const resolvedTo = to ?? shanghaiDayKey(now);
  const resolvedFrom =
    from ?? shanghaiDayKey(new Date(parseShanghaiDay(resolvedTo, 'to').getTime() - 6 * DAY_MS));
  const range = resolveBoundedRange(resolvedFrom, resolvedTo);
  if (range.days > MAX_OVERVIEW_DAYS) {
    throw new UnprocessableEntityException({
      code: 'OVERVIEW_RANGE_TOO_LARGE',
      message: `统计区间不能超过 ${MAX_OVERVIEW_DAYS} 天`,
    });
  }
  return range;
}

/** Audit export requires both bounds and a span of at most 31 Shanghai days. */
export function resolveExportRange(from?: string, to?: string): ResolvedDayRange {
  if (!from || !to) {
    throw new UnprocessableEntityException({
      code: 'EXPORT_RANGE_REQUIRED',
      message: '导出必须同时指定 from 与 to 日期',
    });
  }
  const range = resolveBoundedRange(from, to);
  if (range.days > MAX_EXPORT_DAYS) {
    throw new UnprocessableEntityException({
      code: 'EXPORT_RANGE_TOO_LARGE',
      message: `导出区间不能超过 ${MAX_EXPORT_DAYS} 个自然日`,
    });
  }
  return range;
}

export interface PageCursor {
  at: Date;
  id: string;
}

export function decodePageCursor(cursor?: string): PageCursor | null {
  if (!cursor) {
    return null;
  }
  try {
    return decodeTimeIdCursor(cursor);
  } catch {
    throw new BadRequestException({ code: 'INVALID_CURSOR', message: '分页游标无效' });
  }
}

export function encodePageCursor(at: Date, id: string): string {
  return encodeTimeIdCursor({ at, id });
}

export interface LocationCursor {
  sortOrder: number;
  name: string;
  id: string;
}

export function encodeLocationCursor(cursor: LocationCursor): string {
  return Buffer.from(
    JSON.stringify({ v: 1, s: cursor.sortOrder, n: cursor.name, i: cursor.id }),
    'utf8',
  ).toString('base64url');
}

export function decodeLocationCursor(cursor?: string): LocationCursor | null {
  if (!cursor) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      v?: unknown;
      s?: unknown;
      n?: unknown;
      i?: unknown;
    };
    if (
      parsed.v !== 1 ||
      typeof parsed.s !== 'number' ||
      !Number.isInteger(parsed.s) ||
      typeof parsed.n !== 'string' ||
      parsed.n.length === 0 ||
      typeof parsed.i !== 'string' ||
      !UUID_RE.test(parsed.i)
    ) {
      throw new Error('shape');
    }
    return { sortOrder: parsed.s, name: parsed.n, id: parsed.i };
  } catch {
    throw new BadRequestException({ code: 'INVALID_CURSOR', message: '分页游标无效' });
  }
}

export function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/** RFC 4180 cell with spreadsheet formula neutralization. */
export function csvCell(value: string): string {
  let cell = value;
  if (/^[=+\-@\t\r]/.test(cell)) {
    cell = `'${cell}`;
  }
  if (/[",\r\n]/.test(cell)) {
    cell = `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}
