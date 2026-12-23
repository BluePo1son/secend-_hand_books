import { describe, expect, it } from 'vitest';
import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ADMIN_USERNAME_MAX_LENGTH,
  datetimeLocalToIso,
  formatIsoToBeijingInput,
  validateAdminCredentials,
  validateBookingSettings,
  validateInviteCodeForm,
  validateLocationForm,
  validateRejectReason,
} from './validation';

const now = Date.parse('2026-12-22T07:00:00.000Z'); // 2026-12-22 15:00 Beijing

describe('admin form validation', () => {
  it('aligns administrator credential limits with backend username 80 / password 200', () => {
    expect(ADMIN_USERNAME_MAX_LENGTH).toBe(80);
    expect(ADMIN_PASSWORD_MAX_LENGTH).toBe(200);
    expect(validateAdminCredentials('  admin  ', 'p@ss word ')).toEqual({
      ok: true,
      username: 'admin',
      password: 'p@ss word ',
    });
    expect(validateAdminCredentials('a'.repeat(80), 'p'.repeat(200)).ok).toBe(true);
    expect(validateAdminCredentials('a'.repeat(81), 'secret')).toMatchObject({ ok: false });
    expect(validateAdminCredentials('admin', 'p'.repeat(201))).toMatchObject({ ok: false });
    expect(validateAdminCredentials('   ', 'secret')).toMatchObject({ ok: false });
    expect(validateAdminCredentials('admin', '')).toMatchObject({ ok: false });
  });

  it('interprets datetime-local values as Beijing time and requires a future expiry', () => {
    expect(datetimeLocalToIso('2027-01-31T23:59', now)).toEqual({
      ok: true,
      iso: '2027-01-31T15:59:00.000Z',
    });
    expect(formatIsoToBeijingInput('2027-01-31T15:59:00.000Z')).toBe('2027-01-31T23:59');
    expect(datetimeLocalToIso('2026-12-22T15:00', now)).toMatchObject({ ok: false });
    expect(datetimeLocalToIso('2026-02-31T10:00', now)).toMatchObject({ ok: false });
    expect(datetimeLocalToIso('not-a-date', now)).toMatchObject({ ok: false });
  });

  it('validates invite batch label, future expiry and maxUses range', () => {
    const valid = validateInviteCodeForm(
      { batchLabel: '  2027 春季第一批  ', expiresLocal: '2027-01-31T23:59', maxUses: 30 },
      now,
    );
    expect(valid.errors).toEqual({});
    expect(valid.input).toEqual({
      batchLabel: '2027 春季第一批',
      expiresAt: '2027-01-31T15:59:00.000Z',
      maxUses: 30,
    });

    const invalid = validateInviteCodeForm(
      { batchLabel: ' ', expiresLocal: '2026-12-22T14:59', maxUses: 1001 },
      now,
    );
    expect(invalid.errors.batchLabel).toBeTruthy();
    expect(invalid.errors.expiresAt).toBeTruthy();
    expect(invalid.errors.maxUses).toBeTruthy();
    expect(invalid.input).toBeNull();
    expect(validateInviteCodeForm({ batchLabel: '批次', expiresLocal: '2027-01-01T09:00', maxUses: 0 }, now).errors.maxUses).toBeTruthy();
    expect(validateInviteCodeForm({ batchLabel: '批次', expiresLocal: '2027-01-01T09:00', maxUses: 1.5 }, now).errors.maxUses).toBeTruthy();
  });

  it('validates location name, enabled flag and integer sort order', () => {
    expect(validateLocationForm({ name: '  图书馆门口  ', enabled: true, sortOrder: 1 })).toEqual({
      errors: {},
      input: { name: '图书馆门口', enabled: true, sortOrder: 1 },
    });
    const invalid = validateLocationForm({ name: '', enabled: true, sortOrder: 10000 });
    expect(invalid.errors.name).toBeTruthy();
    expect(invalid.errors.sortOrder).toBeTruthy();
    expect(invalid.input).toBeNull();
    expect(validateLocationForm({ name: '书'.repeat(61), enabled: true, sortOrder: -1 }).errors).toMatchObject({
      name: expect.any(String),
      sortOrder: expect.any(String),
    });
  });

  it('validates booking ranges, time format and a window that fits at least one slot', () => {
    const valid = {
      bookingDays: 7,
      slotMinutes: 30,
      dayStart: '08:00',
      dayEnd: '22:00',
      pendingTtlHours: 24,
    };
    expect(validateBookingSettings(valid)).toEqual({ errors: {}, input: valid });
    expect(validateBookingSettings({ ...valid, bookingDays: 0 }).errors.bookingDays).toBeTruthy();
    expect(validateBookingSettings({ ...valid, slotMinutes: 4 }).errors.slotMinutes).toBeTruthy();
    expect(validateBookingSettings({ ...valid, pendingTtlHours: 169 }).errors.pendingTtlHours).toBeTruthy();
    expect(validateBookingSettings({ ...valid, dayStart: '25:00' }).errors.dayStart).toBeTruthy();
    expect(validateBookingSettings({ ...valid, dayStart: '22:00', dayEnd: '08:00' }).errors.window).toBeTruthy();
    expect(validateBookingSettings({ ...valid, dayStart: '08:00', dayEnd: '08:20', slotMinutes: 30 }).errors.window).toBeTruthy();
    expect(validateBookingSettings({ ...valid, dayStart: '08:00', dayEnd: '08:30', slotMinutes: 30 }).errors).toEqual({});
  });

  it('requires a trimmed rejection reason between 1 and 300 characters', () => {
    expect(validateRejectReason('  材料无法辨认  ')).toEqual({ ok: true, reason: '材料无法辨认' });
    expect(validateRejectReason('   ')).toMatchObject({ ok: false });
    expect(validateRejectReason('因'.repeat(301))).toMatchObject({ ok: false });
  });
});
