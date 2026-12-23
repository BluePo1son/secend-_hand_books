const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TimeIdCursor {
  at: Date;
  id: string;
}

export function encodeTimeIdCursor(cursor: TimeIdCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.at.toISOString(), i: cursor.id }), 'utf8').toString(
    'base64url',
  );
}

export function decodeTimeIdCursor(value: string): TimeIdCursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as {
      t?: unknown;
      i?: unknown;
    };
    if (
      typeof parsed.t !== 'string' ||
      typeof parsed.i !== 'string' ||
      !UUID_PATTERN.test(parsed.i)
    ) {
      throw new Error('shape');
    }
    const at = new Date(parsed.t);
    const year = at.getUTCFullYear();
    if (Number.isNaN(at.getTime()) || year < 1970 || year > 9999) {
      throw new Error('date');
    }
    return { at, id: parsed.i };
  } catch {
    throw new Error('Invalid cursor');
  }
}
