import { describe, expect, it } from 'vitest';
import { MAX_URL_PAGES, parseEnumParam, parsePageCount, parseUuidParam } from './query';

describe('URL query parsing', () => {
  it('accepts only allowlisted enum values and otherwise falls back', () => {
    const allowed = ['OPEN', 'CLOSED'] as const;
    expect(parseEnumParam({ status: 'OPEN' }, 'status', allowed, 'CLOSED')).toBe('OPEN');
    expect(parseEnumParam({ status: 'HACK' }, 'status', allowed, 'CLOSED')).toBe('CLOSED');
    expect(parseEnumParam({}, 'status', allowed, 'CLOSED')).toBe('CLOSED');
  });

  it('bounds cursor page counts and ignores malformed values', () => {
    expect(parsePageCount({})).toBe(1);
    expect(parsePageCount({ pages: '3' })).toBe(3);
    expect(parsePageCount({ pages: '0' })).toBe(1);
    expect(parsePageCount({ pages: '-2' })).toBe(1);
    expect(parsePageCount({ pages: 'abc' })).toBe(1);
    expect(parsePageCount({ pages: '999' })).toBe(MAX_URL_PAGES);
  });

  it('extracts canonical UUIDs only and never treats display text as an ID', () => {
    expect(parseUuidParam({ id: '550E8400-E29B-41D4-A716-446655440000' })).toBe(
      '550e8400-e29b-41d4-a716-446655440000',
    );
    expect(parseUuidParam({ id: 'not-a-uuid' })).toBeNull();
    expect(parseUuidParam({ id: '<script>alert(1)</script>' })).toBeNull();
    expect(parseUuidParam({})).toBeNull();
  });
});
