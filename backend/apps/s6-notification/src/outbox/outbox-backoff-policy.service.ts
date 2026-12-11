import { Injectable } from '@nestjs/common';

/** Exponential backoff with a cap, in milliseconds. */
@Injectable()
export class OutboxBackoffPolicy {
  delayMs(attempts: number): number {
    return Math.min(1000 * 2 ** Math.max(attempts - 1, 0), 60_000);
  }
}
