import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import type { ActorContext } from '../ports/actor-context.port';
import { RefundResumePort } from '../ports/refund-resume.port';
import { RefundCompletionPort } from '../refund-completion.service';
import { RefundRecoveryRepository } from '../repositories/refund-recovery.repository';

export const REFUND_RECOVERY_AFTER_MS = 5 * 60_000;
export const REFUND_RECOVERY_MAX_ATTEMPTS = 5;
const RETRY_CAP_MS = 30 * 60_000;
const SYSTEM_ACTOR: ActorContext = {
  actorId: '00000000-0000-4000-8000-000000000000',
  actorType: 'SYSTEM',
  sessionId: 'refund-recovery',
  roles: [],
};

/**
 * Resumes refunds whose approved intent committed but whose T17 completion did
 * not. It only sees requests that carry a support approval marker, and the S2
 * credit is keyed by refundRequestId, so both crash points (before and after
 * the credit) converge on one credit and one completion.
 *
 * The timer is config-gated (off in tests), unref'd and cleared on destroy;
 * tests call `runOnce` directly. After the attempt cap the intent stays
 * REQUESTED for a human; money is not guessed.
 */
@Injectable()
export class RefundRecoveryWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RefundRecoveryWorker.name);
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly repository: RefundRecoveryRepository,
    private readonly resume: RefundResumePort,
    private readonly completion: RefundCompletionPort,
    @Optional() config?: ConfigService,
  ) {
    this.enabled = config?.get<boolean>('refundRecoveryEnabled') ?? false;
    this.intervalMs = config?.get<number>('refundRecoveryIntervalMs') ?? 300_000;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.runOnce().catch(() => undefined);
    }, this.intervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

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
        // Refuse before the credit when the refund could not be completed.
        await this.completion.assertCreditable(intent.refundRequestId);
        // The credit is idempotent by refundRequestId: a retry after a lost
        // response reads the stored ack instead of moving money again.
        const credit = await this.resume.credit(intent);
        const view = await this.completion.completeAfterCredit({
          refundRequestId: intent.refundRequestId,
          ledgerTransactionId: credit.ledgerTransactionId,
          actor: SYSTEM_ACTOR,
          now,
        });
        if (view) {
          completed += 1;
        }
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
