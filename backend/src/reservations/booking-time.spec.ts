import {
  addCalendarDays,
  findBookableSlot,
  generateBookingSlots,
  localDateString,
  zonedDateTimeToUtc,
} from './booking-time';

const rules = {
  bookingDays: 7,
  slotMinutes: 30,
  dayStart: '08:00',
  dayEnd: '22:00',
  pendingTtlHours: 24,
};

describe('booking-time Asia/Shanghai slots', () => {
  it('starts after server now, ends the final slot at 22:00, and covers exactly bookingDays local days', () => {
    const now = new Date('2026-12-23T00:00:00.000Z'); // 08:00 Shanghai
    const slots = generateBookingSlots(rules, now);
    expect(slots).toHaveLength(195);
    expect(slots[0]).toEqual({
      start: '2026-12-23T00:30:00.000Z',
      end: '2026-12-23T01:00:00.000Z',
    });
    expect(slots[slots.length - 1]).toEqual({
      start: '2026-12-29T13:30:00.000Z',
      end: '2026-12-29T14:00:00.000Z',
    });
    expect(slots.every((slot, index) => index === 0 || Date.parse(slots[index - 1].start) < Date.parse(slot.start))).toBe(true);
  });

  it('returns no today slots at/after closing and starts the next local day at 08:00', () => {
    const now = new Date('2026-12-23T14:00:00.000Z'); // 22:00 Shanghai
    const slots = generateBookingSlots(rules, now);
    expect(slots).toHaveLength(168);
    expect(slots[0]).toEqual({
      start: '2026-12-24T00:00:00.000Z',
      end: '2026-12-24T00:30:00.000Z',
    });
  });

  it('rejects unaligned, past, closing-overflow, disabled-minute and out-of-range slots', () => {
    const now = new Date('2026-12-23T00:00:00.000Z');
    expect(findBookableSlot(rules, now, new Date('2026-12-23T00:30:00.000Z'))).toBeDefined();
    expect(findBookableSlot(rules, now, new Date('2026-12-23T00:00:00.000Z'))).toBeUndefined();
    expect(findBookableSlot(rules, now, new Date('2026-12-23T00:37:00.000Z'))).toBeUndefined();
    expect(findBookableSlot(rules, now, new Date('2026-12-23T13:30:00.000Z'))).toBeDefined();
    expect(findBookableSlot(rules, now, new Date('2026-12-23T14:00:00.000Z'))).toBeUndefined();
    expect(findBookableSlot(rules, now, new Date('2026-12-30T00:00:00.000Z'))).toBeUndefined();
  });

  it('handles local-midnight calendar rollover and offset conversion', () => {
    const instant = new Date('2026-12-23T16:30:00.000Z'); // 2026-12-24 00:30 Shanghai
    expect(localDateString(instant)).toBe('2026-12-24');
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(zonedDateTimeToUtc('2026-12-24', '08:00').toISOString()).toBe('2026-12-24T00:00:00.000Z');
  });
});
