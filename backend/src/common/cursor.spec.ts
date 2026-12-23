import { decodeTimeIdCursor, encodeTimeIdCursor } from './cursor';

describe('time/id cursor', () => {
  const at = new Date('2026-12-22T08:00:00.000Z');
  const id = '11111111-1111-4111-8111-111111111111';

  it('round-trips a timestamp and UUID', () => {
    const encoded = encodeTimeIdCursor({ at, id });
    expect(encoded).not.toContain('2026');
    expect(decodeTimeIdCursor(encoded)).toEqual({ at, id });
  });

  it.each([
    'not-a-cursor',
    Buffer.from('{}').toString('base64url'),
    Buffer.from(JSON.stringify({ t: 'bad', i: id })).toString('base64url'),
    Buffer.from(JSON.stringify({ t: '+275760-09-13T00:00:00.000Z', i: id })).toString('base64url'),
    Buffer.from(JSON.stringify({ t: '-271821-04-20T00:00:00.000Z', i: id })).toString('base64url'),
  ])(
    'rejects malformed cursor %s',
    (bad) => {
      expect(() => decodeTimeIdCursor(bad)).toThrow(/cursor/i);
    },
  );
});
