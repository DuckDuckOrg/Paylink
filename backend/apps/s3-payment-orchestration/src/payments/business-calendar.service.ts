import { Injectable } from '@nestjs/common';

const CAIRO = 'Africa/Cairo';
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class BusinessCalendar {
  cairoDate(instant: Date): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: CAIRO,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(instant);
    const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
    const month = parts.find((p) => p.type === 'month')?.value ?? '01';
    const day = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${year}-${month}-${day}`;
  }

  refundDeadline(completedAt: Date, calendarDays = 30): Date {
    return new Date(completedAt.getTime() + calendarDays * DAY_MS);
  }

  nextBatchPickup(now: Date): Date {
    return new Date(now.getTime() + DAY_MS);
  }
}
