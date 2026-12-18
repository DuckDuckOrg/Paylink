import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { RequeryScheduler } from '../../payments/requery-scheduler.service';

/**
 * Runs the bounded re-queries on a timer. Disabled by config (and in tests),
 * unref'd so it never keeps the process alive, cleared on destroy.
 */
@Injectable()
export class UnknownResolverWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly scheduler: RequeryScheduler,
    config: ConfigService,
  ) {
    this.enabled = config.get<boolean>('unknownResolverEnabled') ?? true;
    this.intervalMs = config.get<number>('unknownResolverIntervalMs') ?? 60_000;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick().catch(() => undefined);
    }, this.intervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async tick(now = new Date()): Promise<void> {
    await this.scheduler.runDue(now);
  }
}
