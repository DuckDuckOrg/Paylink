import { Injectable, Logger } from '@nestjs/common';
import { RefundResumePort } from '../ports/refund-resume.port';
import { RefundRecoveryRepository } from '../repositories/refund-recovery.repository';

export const REFUND_RECOVERY_AFTER_MS = 5 * 60_000;
export const REFUND_RECOVERY_MAX_ATTEMPTS = 5;
const RETRY_CAP_MS = 30 * 60_000;

/**
 * Resumes refunds whose intent committed but whose completion did not. Both
 * crash points (before and after the S2 credit) converge on one credit because
 * the credit is keyed by refundRequestId and completion is a compare-and-set.
 * After the attempt cap the intent stays REQUESTED for a human; money is not
 * guessed.
 */
@Injectable()
export class RefundRecoveryWorker {
  private readonly logger = new Logger(RefundRecoveryWorker.name);

  constructor(
    private readonly repository: RefundRecoveryRepository,
    private readonly resume: RefundResumePort,
  ) {}

  async runOnce(now = new Date(), limit = 50): Promise<number> {
    const requestedBefore = new Date(now.getTime() - REFUND_RECOVERY_AFTER_MS);
    const intents = await this.repository.findRecoverable(
      now,
      requestedBefore,
      REFUND_RECOVERY_MAX_ATTEMPTS,
      limit,
    );

    let completed = 0;
    for (const intent of intents) {
      try {
        const credit = await this.resume.credit(intent);
        await this.repository.complete(intent.refundRequestId, credit.ledgerTransactionId, now);
        completed += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`refund ${intent.refundRequestId} recovery failed: ${message}`);
        await this.repository.markAttempt(
          intent.refundRequestId,
          message,
          this.nextAttempt(intent.attempts + 1, now),
        );
      }
    }

    return completed;
  }

  private nextAttempt(attempts: number, now: Date): Date {
    return new Date(now.getTime() + refundRetryDelayMs(attempts));
  }
}

/** Exponential backoff with a cap; attempts is already the next attempt number. */
export function refundRetryDelayMs(attempts: number): number {
  return Math.min(2 ** attempts * 30_000, RETRY_CAP_MS);
}
