import { createHmac } from 'node:crypto';

export const STUDENT_ID_MIN_LENGTH = 4;
export const STUDENT_ID_MAX_LENGTH = 20;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 20;

const STUDENT_ID_PATTERN = /^[A-Za-z0-9]+$/;
const LETTER_PATTERN = /[A-Za-z]/;
const DIGIT_PATTERN = /[0-9]/;

/**
 * Normalizes a raw student ID: removes leading/trailing and accidental inner whitespace,
 * keeps leading zeros, and upper-cases letters. Length and exact character set follow the
 * school's rule instead of assuming one fixed digit count.
 */
export function normalizeStudentId(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

export function isValidStudentId(normalized: string): boolean {
  return (
    normalized.length >= STUDENT_ID_MIN_LENGTH &&
    normalized.length <= STUDENT_ID_MAX_LENGTH &&
    STUDENT_ID_PATTERN.test(normalized)
  );
}

export function maskStudentId(normalized: string): string {
  if (normalized.length <= 6) {
    return `${normalized.slice(0, 2)}****`;
  }
  return `${normalized.slice(0, 4)}****${normalized.slice(-2)}`;
}

export function hashStudentId(normalized: string, secret: string): string {
  return createHmac('sha256', secret).update(normalized, 'utf8').digest('hex');
}

/**
 * Returns `null` when the password satisfies the rule, otherwise the user-facing message.
 */
export function validatePassword(password: string, normalizedStudentId: string): string | null {
  const length = Array.from(password).length;
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH) {
    return `密码为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 位字母与数字组合`;
  }
  if (!LETTER_PATTERN.test(password) || !DIGIT_PATTERN.test(password)) {
    return `密码为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 位字母与数字组合`;
  }
  if (password.toUpperCase() === normalizedStudentId.toUpperCase()) {
    return '密码不能与学号相同';
  }
  return null;
}

export function normalizeNickname(raw: string | undefined | null): string | null {
  if (raw === undefined || raw === null) {
    return '';
  }
  return raw.trim();
}

export function isValidNickname(nickname: string): boolean {
  const length = Array.from(nickname).length;
  return length >= 2 && length <= 12;
}

export function defaultNickname(random = Math.random): string {
  const suffix = String(Math.floor(random() * 10000)).padStart(4, '0');
  return `同学${suffix}`;
}

export function isValidAvatarKey(value: string): boolean {
  return value === 'avatar_default' || value === 'avatar_leaf' || value === 'avatar_sun';
}
