import { createHash, randomBytes } from 'node:crypto';

export function hashInviteCode(code: string): string {
  return createHash('sha256').update(code.trim(), 'utf8').digest('hex');
}

export function generateInviteCode(): string {
  return `SX-${randomBytes(6).toString('hex').toUpperCase()}`;
}

