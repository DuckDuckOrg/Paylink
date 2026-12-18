import { Injectable, Logger } from '@nestjs/common';
import type { PaymentRetry } from '@prisma/client';
import { UnknownResolutionService } from '../unknown-resolution/unknown-resolution-service.service';
import { PaymentRetryRepository } from './repositories/payment-retry.repository';

/** Long enough for one resolve cycle; a crashed worker's row becomes due again. */
export const RETRY_LEASE_MS = 5 * 60_000;

/**
 * Thin policy over the retry queue: lease one due attempt per row, ask the
 * resolver for an outcome, apply it. A failure on one row is rescheduled and
 * never stops the batch.
 */
@Injectable()
export class RequeryScheduler {
  private readonly logger = new Logger(RequeryScheduler.name);

  constructor(
    private readonly retries: PaymentRetryRepository,
    private readonly resolver: UnknownResolutionService,
  ) {}

  due(now = new Date()): Promise<PaymentRetry[]> {
    return this.retries.findDue(now);
  }

  async runDue(now = new Date()): Promise<number> {
    const rows = await this.due(now);
    let processed = 0;

    for (const row of rows) {
      try {
        const claimed = await this.retries.claim(
          row.retryId,
          row.attemptNo,
          now,
          new Date(now.getTime() + RETRY_LEASE_MS),
        );
        if (!claimed) {
          continue;
        }
        const outcome = await this.resolver.resolve(row.paymentRef, now);
        await this.resolver.applyResult(outcome);
        processed += 1;
      } catch (error) {
        this.logger.warn(
          `retry ${row.retryId} for ${row.paymentRef} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        await this.resolver.rescheduleAfterFailure(row, now).catch(() => undefined);
      }
    }

    return processed;
  }
}
