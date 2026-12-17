import { BadRequestException } from '@nestjs/common';

const CAIRO = 'Africa/Cairo';
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const CAIRO_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

interface CairoParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function cairoParts(instant: Date): CairoParts {
  const parts = CAIRO_FORMAT.formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

/** Cairo's UTC offset at an instant, in milliseconds. */
function cairoOffsetMs(instant: Date): number {
  const parts = cairoParts(instant);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Parses a strict `YYYY-MM-DD` value, or returns null when it is not a real day. */
export function parseBusinessDate(value: string): Date | null {
  const match = DATE_ONLY.exec(value);
  if (!match) {
    return null;
  }
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? date
    : null;
}

/** Parses a required business date or rejects the request with 400. */
export function requireBusinessDate(value: string, field = 'date'): Date {
  const date = parseBusinessDate(value);
  if (!date) {
    throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
  }
  return date;
}

/** Date-only wire form of a stored `@db.Date` value. */
export function formatBusinessDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Cairo calendar date of an instant, as `YYYY-MM-DD`. */
export function cairoBusinessDate(instant: Date): string {
  const parts = cairoParts(instant);
  return [
    String(parts.year).padStart(4, '0'),
    String(parts.month).padStart(2, '0'),
    String(parts.day).padStart(2, '0'),
  ].join('-');
}

/** Moves a UTC-midnight business date by whole calendar days. */
export function addBusinessDays(date: Date, days: number): Date {
  const moved = new Date(date.getTime());
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved;
}

/**
 * The half-open UTC range of one Cairo business day. Cairo is UTC+2 or UTC+3
 * depending on DST, so the range is derived from the timezone rules instead of
 * a fixed offset or the server's local timezone.
 */
export function cairoBusinessDayRange(value: string): { from: Date; to: Date } {
  const date = requireBusinessDate(value);
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + 1);
  return { from: cairoDayStart(date), to: cairoDayStart(next) };
}

function cairoDayStart(date: Date): Date {
  const target = date.getTime();
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();

  // Offset can differ from midnight on a DST transition day, so probe both
  // sides of the date and keep every instant that lands on the wanted day.
  const offsets = new Set([
    cairoOffsetMs(new Date(target - 2 * 24 * 60 * 60 * 1000)),
    cairoOffsetMs(new Date(target + 2 * 24 * 60 * 60 * 1000)),
  ]);
  const candidates = [...offsets]
    .map((offset) => target - offset)
    .filter((instant) => {
      const local = cairoParts(new Date(instant));
      return local.year === year && local.month === month + 1 && local.day === day;
    })
    .sort((left, right) => left - right);

  if (candidates.length === 0) {
    throw new RangeError(`No Cairo midnight for ${date.toISOString()}`);
  }
  return new Date(candidates[0]);
}
