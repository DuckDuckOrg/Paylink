import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { SettlementRecordRepository } from '../repositories/settlement-record.repository';
import { ReconciliationEngine } from '../reconciliation-engine.service';
import { addBusinessDays, cairoBusinessDate, requireBusinessDate } from '../../common/business-day';

const TICK_INTERVAL_MS = 60_000;

/**
 * Nightly driver: once a minute, reconcile the previous Cairo business day's
 * imported settlement records that have no run yet. Reconciliation itself is
 * idempotent per settlement record, so overlapping ticks are safe.
 */
@Injectable()
export class ReconciliationSchedulerWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReconciliationSchedulerWorker.name);
  private readonly enabled: boolean;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly records: SettlementRecordRepository,
    private readonly engine: ReconciliationEngine,
    config: ConfigService,
  ) {
    this.enabled = config.get<boolean>('eventsConsumerEnabled') ?? true;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick(new Date()).catch((error: unknown) =>
        this.logger.error(`reconciliation tick failed: ${String(error)}`),
      );
    }, TICK_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  /** Reconciles the previous Cairo day; returns how many runs were started. */
  async tick(now: Date): Promise<number> {
    const today = requireBusinessDate(cairoBusinessDate(now));
    const pending = await this.records.findPendingForDate(addBusinessDays(today, -1));
    let reconciled = 0;

    for (const record of pending) {
      try {
        await this.engine.reconcile(record.businessDate, record.billerId);
        reconciled += 1;
      } catch (error) {
        this.logger.error(`reconcile ${record.settlementRecordId} failed: ${String(error)}`);
      }
    }
    return reconciled;
  }
}
