import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { PaymentRepository } from '../../payments/repositories/payment.repository';
import { PaymentRetryRepository } from '../../payments/repositories/payment-retry.repository';
import { UnknownResolutionService } from '../unknown-resolution-service.service';

/** Drains due TIMEOUT_REQUERY rows for payments stuck in UNKNOWN. */
@Injectable()
export class UnknownResolverWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(UnknownResolverWorker.name);
  private readonly enabled: boolean;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly retries: PaymentRetryRepository,
    private readonly payments: PaymentRepository,
    private readonly resolution: UnknownResolutionService,
    config: ConfigService,
  ) {
    this.enabled = config.get<boolean>('unknownResolverEnabled') ?? true;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.runOnce().catch(() => undefined);
    }, 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  async runOnce(now = new Date(), limit = 50): Promise<number> {
    const due = (await this.retries.findDue(now))
      .filter((retry) => retry.retryKind === 'TIMEOUT_REQUERY')
      .slice(0, limit);
    let resolved = 0;

    for (const retry of due) {
      const payment = await this.payments.findByRef(retry.paymentRef);
      if (!payment || payment.state !== 'UNKNOWN') {
        await this.retries.save({ ...retry, status: 'DONE', lastResult: 'NOT_UNKNOWN' });
        continue;
      }
      try {
        const outcome = await this.resolution.requery(payment, retry, now);
        if (outcome === 'RESOLVED') {
          resolved += 1;
        }
      } catch (error) {
        this.logger.warn(
          `re-query ${retry.paymentRef} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    return resolved;
  }
}
