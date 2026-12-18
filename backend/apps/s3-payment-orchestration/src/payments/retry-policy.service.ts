import { Injectable } from '@nestjs/common';
import type { RetryKind } from '@prisma/client';

export interface RetrySchedule {
  attemptNo: number;
  maxAttempts: number;
  nextDueAt: Date;
}

const MINUTE = 60 * 1000;

/**
 * Bounded retry schedules for holds that are not final yet. A live biller is
 * re-queried at +1/+5/+15 minutes; a batch result is picked up on the next day.
 * Exhaustion escalates to support; it never releases funds.
 */
@Injectable()
export class RetryPolicy {
  schedule(kind: RetryKind, attemptNo: number, from: Date): RetrySchedule {
    if (kind === 'TIMEOUT_REQUERY') {
      const delays = [1, 5, 15];
      const maxAttempts = delays.length;
      const delay = delays[Math.min(attemptNo, maxAttempts) - 1];
      return {
        attemptNo,
        maxAttempts,
        nextDueAt: new Date(from.getTime() + delay * MINUTE),
      };
    }

    const maxAttempts = 2;
    return {
      attemptNo,
      maxAttempts,
      nextDueAt: new Date(from.getTime() + 24 * 60 * MINUTE),
    };
  }

  isExhausted(schedule: RetrySchedule): boolean {
    return schedule.attemptNo >= schedule.maxAttempts;
  }
}
