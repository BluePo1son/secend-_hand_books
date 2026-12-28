import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRosterCsv } from './roster-csv.mjs';

test('rejects a header-only roster instead of treating it as an empty replacement', () => {
  assert.throws(() => parseRosterCsv('studentId,eligible\n'), /no student rows/i);
});

test('accepts UTF-8 BOM, case-insensitive headers, and common eligible spellings', () => {
  const entries = parseRosterCsv(
    '\uFEFFstudentId,eligible\n20230001,TRUE\n20230002,是\n20230003,Yes\n20230004,false\n20230005,否\n',
  );
  assert.deepEqual([...entries.entries()], [
    ['20230001', true],
    ['20230002', true],
    ['20230003', true],
    ['20230004', false],
    ['20230005', false],
  ]);
});

test('rejects unknown eligibility values instead of silently disabling students', () => {
  assert.throws(() => parseRosterCsv('studentId,eligible\n20230001,maybe\n'), /eligible/i);
});
