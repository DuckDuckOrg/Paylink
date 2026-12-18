import { Injectable } from '@nestjs/common';

export const REQUERY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000] as const;
export const MAX_REQUERY_ATTEMPTS = REQUERY_DELAYS_MS.length;

@Injectable()
export class RetryPolicy {
  maxAttempts(): number {
    return MAX_REQUERY_ATTEMPTS;
  }

  delayMsForAttempt(attemptNo: number): number | null {
    if (attemptNo < 1 || attemptNo > REQUERY_DELAYS_MS.length) {
      return null;
    }
    return REQUERY_DELAYS_MS[attemptNo - 1];
  }

  nextDueAt(attemptNo: number, from = new Date()): Date | null {
    const delay = this.delayMsForAttempt(attemptNo);
    return delay === null ? null : new Date(from.getTime() + delay);
  }
}
