import type { BookingSettings } from '../services/types';

export interface ValidationResult<T> {
  errors: Record<string, string>;
  input: T | null;
}

export const ADMIN_USERNAME_MAX_LENGTH = 80;
export const ADMIN_PASSWORD_MAX_LENGTH = 200;

export type AdminCredentialValidation =
  | { ok: true; username: string; password: string }
  | { ok: false; message: string };

/** Mirrors backend AdminLoginDto: trimmed username 1–80, raw password 1–200. */
export function validateAdminCredentials(
  username: string,
  password: string,
): AdminCredentialValidation {
  const normalizedUsername = username.trim();
  if (!normalizedUsername || !password) {
    return { ok: false, message: '请输入管理员账号和密码' };
  }
  if (normalizedUsername.length > ADMIN_USERNAME_MAX_LENGTH) {
    return { ok: false, message: `管理员账号不能超过 ${ADMIN_USERNAME_MAX_LENGTH} 个字符` };
  }
  if (password.length > ADMIN_PASSWORD_MAX_LENGTH) {
    return { ok: false, message: `密码不能超过 ${ADMIN_PASSWORD_MAX_LENGTH} 个字符` };
  }
  return { ok: true, username: normalizedUsername, password };
}

const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const TIME_24H = /^([01]\d|2[0-3]):[0-5]\d$/;

export function formatIsoToBeijingInput(iso: string): string {
  const milliseconds = Date.parse(iso);
  if (Number.isNaN(milliseconds)) {
    return '';
  }
  const date = new Date(milliseconds + 8 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

export function datetimeLocalToIso(
  value: string,
  nowMs: number = Date.now(),
): { ok: true; iso: string } | { ok: false; message: string } {
  const local = value.trim();
  if (!LOCAL_DATETIME.test(local)) {
    return { ok: false, message: '请选择完整的北京时间日期与时分' };
  }
  const milliseconds = Date.parse(`${local}:00+08:00`);
  if (
    Number.isNaN(milliseconds) ||
    formatIsoToBeijingInput(new Date(milliseconds).toISOString()) !== local
  ) {
    return { ok: false, message: '请选择有效的日期与时间' };
  }
  if (milliseconds <= nowMs) {
    return { ok: false, message: '过期时间必须晚于当前时间' };
  }
  return { ok: true, iso: new Date(milliseconds).toISOString() };
}

export interface InviteCodeFormValues {
  batchLabel: string;
  expiresLocal: string;
  maxUses: number | null;
}

export function validateInviteCodeForm(
  values: InviteCodeFormValues,
  nowMs: number = Date.now(),
): ValidationResult<{ batchLabel: string; expiresAt: string; maxUses: number }> {
  const errors: Record<string, string> = {};
  const batchLabel = values.batchLabel.trim();
  if (batchLabel.length < 1 || batchLabel.length > 80) {
    errors.batchLabel = '批次名称需为 1–80 个字符';
  }
  const expiry = datetimeLocalToIso(values.expiresLocal, nowMs);
  if (!expiry.ok) {
    errors.expiresAt = expiry.message;
  }
  if (
    values.maxUses === null ||
    typeof values.maxUses !== 'number' ||
    !Number.isInteger(values.maxUses) ||
    values.maxUses < 1 ||
    values.maxUses > 1000
  ) {
    errors.maxUses = '可使用次数需为 1–1000 的整数';
  }
  if (Object.keys(errors).length > 0 || !expiry.ok || values.maxUses === null) {
    return { errors, input: null };
  }
  return {
    errors,
    input: { batchLabel, expiresAt: expiry.iso, maxUses: values.maxUses },
  };
}

export interface LocationFormValues {
  name: string;
  enabled: boolean;
  sortOrder: number | null;
}

export function validateLocationForm(
  values: LocationFormValues,
): ValidationResult<{ name: string; enabled: boolean; sortOrder: number }> {
  const errors: Record<string, string> = {};
  const name = values.name.trim();
  if (name.length < 1 || name.length > 60) {
    errors.name = '地点名称需为 1–60 个字符';
  }
  if (
    values.sortOrder === null ||
    typeof values.sortOrder !== 'number' ||
    !Number.isInteger(values.sortOrder) ||
    values.sortOrder < 0 ||
    values.sortOrder > 9999
  ) {
    errors.sortOrder = '排序值需为 0–9999 的整数';
  }
  if (typeof values.enabled !== 'boolean') {
    errors.enabled = '请选择启用状态';
  }
  if (
    Object.keys(errors).length > 0 ||
    values.sortOrder === null ||
    typeof values.enabled !== 'boolean'
  ) {
    return { errors, input: null };
  }
  return {
    errors,
    input: { name, enabled: values.enabled, sortOrder: values.sortOrder },
  };
}

function timeToMinutes(value: string): number | null {
  if (!TIME_24H.test(value)) {
    return null;
  }
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export interface BookingSettingsFormValues {
  bookingDays: number | null;
  slotMinutes: number | null;
  dayStart: string;
  dayEnd: string;
  pendingTtlHours: number | null;
}

export function validateBookingSettings(
  values: BookingSettingsFormValues,
): ValidationResult<BookingSettings> {
  const errors: Record<string, string> = {};
  const integerInRange = (
    value: number | null,
    min: number,
    max: number,
    label: string,
  ): value is number => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      errors[label] = `请输入 ${min}–${max} 的整数`;
      return false;
    }
    return true;
  };

  integerInRange(values.bookingDays, 1, 30, 'bookingDays');
  const slotValid = integerInRange(values.slotMinutes, 5, 240, 'slotMinutes');
  integerInRange(values.pendingTtlHours, 1, 168, 'pendingTtlHours');
  const start = timeToMinutes(values.dayStart.trim());
  const end = timeToMinutes(values.dayEnd.trim());
  if (start === null) {
    errors.dayStart = '开始时间须为 HH:mm（24 小时制）';
  }
  if (end === null) {
    errors.dayEnd = '结束时间须为 HH:mm（24 小时制）';
  }
  if (
    start !== null &&
    end !== null &&
    slotValid &&
    (start >= end || values.slotMinutes === null || end - start < values.slotMinutes)
  ) {
    errors.window = '结束时间必须晚于开始时间，且时间窗口至少容纳一个预约时段';
  }
  if (
    Object.keys(errors).length > 0 ||
    values.bookingDays === null ||
    values.slotMinutes === null ||
    values.pendingTtlHours === null
  ) {
    return { errors, input: null };
  }
  return {
    errors,
    input: {
      bookingDays: values.bookingDays,
      slotMinutes: values.slotMinutes,
      dayStart: values.dayStart.trim(),
      dayEnd: values.dayEnd.trim(),
      pendingTtlHours: values.pendingTtlHours,
    },
  };
}

export function validateRejectReason(
  value: string,
): { ok: true; reason: string } | { ok: false; message: string } {
  const reason = value.trim();
  if (reason.length < 1 || reason.length > 300) {
    return { ok: false, message: '请填写 1–300 字驳回原因' };
  }
  return { ok: true, reason };
}
