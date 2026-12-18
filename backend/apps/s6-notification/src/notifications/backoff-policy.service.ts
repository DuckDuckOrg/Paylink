import { Injectable } from '@nestjs/common';

const DELAYS_MS = [30_000, 120_000, 600_000];

@Injectable()
export class BackoffPolicy {
  nextDueAt(attemptNo: number, now: Date = new Date()): Date {
    const delay = DELAYS_MS[Math.min(attemptNo - 1, DELAYS_MS.length - 1)] ?? DELAYS_MS[0];
    return new Date(now.getTime() + delay);
  }
}
