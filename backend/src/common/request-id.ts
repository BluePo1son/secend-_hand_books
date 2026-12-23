import { randomUUID } from 'node:crypto';

export const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export function resolveRequestId(supplied: string | undefined): string {
  return supplied && REQUEST_ID_PATTERN.test(supplied) ? supplied : randomUUID();
}
