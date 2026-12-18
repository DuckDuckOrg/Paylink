import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { RetryKind, RetryStatus } from '@prisma/client';
import { BusinessCalendar } from './business-calendar.service';
import { RetryPolicy } from './retry-policy.service';

export interface ScheduledRetryDraft {
  retryId: string;
  paymentRef: string;
  retryKind: RetryKind;
  attemptNo: number;
  maxAttempts: number;
  nextDueAt: Date;
  status: RetryStatus;
  lastResult: string | null;
}

@Injectable()
export class RequeryScheduler {
  constructor(
    private readonly policy: RetryPolicy,
    private readonly calendar: BusinessCalendar,
  ) {}

  scheduleTimeoutRequery(paymentRef: string, now = new Date()): ScheduledRetryDraft {
    const nextDueAt = this.policy.nextDueAt(1, now) ?? new Date(now.getTime() + 60_000);
    return {
      retryId: randomUUID(),
      paymentRef,
      retryKind: 'TIMEOUT_REQUERY',
      attemptNo: 1,
      maxAttempts: this.policy.maxAttempts(),
      nextDueAt,
      status: 'PENDING',
      lastResult: null,
    };
  }

  scheduleBatchPickup(paymentRef: string, now = new Date()): ScheduledRetryDraft {
    return {
      retryId: randomUUID(),
      paymentRef,
      retryKind: 'BATCH_RESULT',
      attemptNo: 1,
      maxAttempts: 1,
      nextDueAt: this.calendar.nextBatchPickup(now),
      status: 'PENDING',
      lastResult: null,
    };
  }
}
