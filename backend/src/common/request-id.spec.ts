import { resolveRequestId } from './request-id';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('resolveRequestId', () => {
  it.each(['req-1', 'Trace.ID_2026', 'a'.repeat(64)])('accepts the safe supplied id %s', (value) => {
    expect(resolveRequestId(value)).toBe(value);
  });

  it.each([
    undefined,
    '',
    'has space',
    'line\nbreak',
    '<script>alert(1)</script>',
    '中文请求编号',
    'a'.repeat(65),
    'valid-prefix<script>',
  ])('replaces an invalid or overlong supplied id with a fresh UUID: %p', (value) => {
    const resolved = resolveRequestId(value);
    expect(resolved).not.toBe(value);
    expect(resolved).toMatch(UUID_PATTERN);
  });
});
