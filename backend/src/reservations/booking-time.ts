export const BUSINESS_TIMEZONE = 'Asia/Shanghai';

export interface BookingRules {
  bookingDays: number;
  slotMinutes: number;
  dayStart: string;
  dayEnd: string;
  pendingTtlHours: number;
}

export interface BookableSlot {
  start: string;
  end: string;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let cached = formatterCache.get(timeZone);
  if (!cached) {
    cached = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, cached);
  }
  return cached;
}

export function zonedParts(date: Date, timeZone = BUSINESS_TIMEZONE): ZonedParts {
  const values: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(date)) {
    if (part.type !== 'literal') {
      values[part.type] = Number(part.value);
    }
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

export function localDateString(date: Date, timeZone = BUSINESS_TIMEZONE): string {
  const parts = zonedParts(date, timeZone);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function addCalendarDays(dateString: string, days: number): string {
  const [year, month, day] = dateString.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

function parseHHmm(value: string): { hour: number; minute: number } {
  const [hour, minute] = value.split(':').map(Number);
  return { hour, minute };
}

/** Converts a wall-clock date/time in timeZone to the UTC instant (iterative offset resolution). */
export function zonedDateTimeToUtc(
  dateString: string,
  timeString: string,
  timeZone = BUSINESS_TIMEZONE,
): Date {
  const [year, month, day] = dateString.split('-').map(Number);
  const { hour, minute } = parseHHmm(timeString);
  const targetWallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = targetWallClockAsUtc;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = zonedParts(new Date(guess), timeZone);
    const actualWallClockAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const offset = actualWallClockAsUtc - guess;
    const next = targetWallClockAsUtc - offset;
    if (next === guess) {
      break;
    }
    guess = next;
  }
  return new Date(guess);
}

/**
 * Server-authoritative inventory of future slots for today + bookingDays - 1 local days.
 * Today's already-started slots are excluded; the last slot must end by dayEnd.
 */
export function generateBookingSlots(
  rules: BookingRules,
  now: Date,
  timeZone = BUSINESS_TIMEZONE,
): BookableSlot[] {
  const nowMs = now.getTime();
  const slotMs = rules.slotMinutes * 60_000;
  const today = localDateString(now, timeZone);
  const slots: BookableSlot[] = [];
  for (let dayOffset = 0; dayOffset < rules.bookingDays; dayOffset += 1) {
    const dateString = addCalendarDays(today, dayOffset);
    const dayStartMs = zonedDateTimeToUtc(dateString, rules.dayStart, timeZone).getTime();
    const dayEndMs = zonedDateTimeToUtc(dateString, rules.dayEnd, timeZone).getTime();
    for (let startMs = dayStartMs; startMs + slotMs <= dayEndMs; startMs += slotMs) {
      if (startMs > nowMs) {
        slots.push({
          start: new Date(startMs).toISOString(),
          end: new Date(startMs + slotMs).toISOString(),
        });
      }
    }
  }
  return slots;
}

export function findBookableSlot(
  rules: BookingRules,
  now: Date,
  slotStart: Date,
  timeZone = BUSINESS_TIMEZONE,
): BookableSlot | undefined {
  const target = slotStart.getTime();
  return generateBookingSlots(rules, now, timeZone).find(
    (slot) => Date.parse(slot.start) === target,
  );
}

export function formatShanghaiDateTime(date: Date): string {
  const p = zonedParts(date, BUSINESS_TIMEZONE);
  return `${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}
