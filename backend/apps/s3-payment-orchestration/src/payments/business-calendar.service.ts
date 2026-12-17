import { Injectable } from '@nestjs/common';

const CAIRO = 'Africa/Cairo';

/** Egypt-local calendar helpers: limits, promotions and batches use this day. */
@Injectable()
export class BusinessCalendar {
  /** `YYYY-MM-DD` in Africa/Cairo. */
  businessDate(now: Date): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: CAIRO,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
    return `${part('year')}-${part('month')}-${part('day')}`;
  }

  /** Cairo hour 0-23, used by the batch cut-off. */
  hourOfDay(now: Date): number {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: CAIRO,
      hour: '2-digit',
      hour12: false,
    }).formatToParts(now);
    return Number(parts.find((entry) => entry.type === 'hour')?.value ?? '0');
  }

  isBatchCutoff(now: Date, cutoffHour = 14): boolean {
    return this.hourOfDay(now) >= cutoffHour;
  }

  plusDays(now: Date, days: number): Date {
    return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  }
}
