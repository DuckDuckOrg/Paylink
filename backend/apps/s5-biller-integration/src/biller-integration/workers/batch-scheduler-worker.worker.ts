import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { NetCoCsvCodec } from '../net-co-csv-codec.service';
import { BatchFileRepository } from '../repositories/batch-file.repository';
import { BatchItemRepository } from '../repositories/batch-item.repository';

/**
 * Submits closed NetCo batch files to the drop directory and imports result
 * files. Files are the external system boundary, so this worker only touches
 * S5's own batch rows plus the configured directories.
 */
@Injectable()
export class BatchSchedulerWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BatchSchedulerWorker.name);
  private readonly dropDir: string;
  private readonly resultDir: string;
  private readonly enabled: boolean;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly files: BatchFileRepository,
    private readonly items: BatchItemRepository,
    private readonly codec: NetCoCsvCodec,
    config: ConfigService,
  ) {
    this.dropDir =
      config.get<string>('NETCO_DROP_DIR') ?? process.env.NETCO_DROP_DIR ?? './var/netco/out';
    this.resultDir =
      config.get<string>('NETCO_RESULT_DIR') ?? process.env.NETCO_RESULT_DIR ?? './var/netco/in';
    this.enabled = config.get<boolean>('netcoBatchSchedulerEnabled') ?? true;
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

  async runOnce(now = new Date()): Promise<{ submitted: number; processed: number }> {
    const submitted = await this.submitOpenBatches(now);
    const processed = await this.importResults(now);
    return { submitted, processed };
  }

  private async submitOpenBatches(now: Date): Promise<number> {
    const open = await this.files.findMany({ where: { status: 'OPEN' } });
    if (open.length === 0) {
      return 0;
    }
    mkdirSync(this.dropDir, { recursive: true });
    let count = 0;
    for (const file of open) {
      const items = await this.items.findByFile(file.batchId);
      const csv = this.codec.encode(
        items.map((item) => ({
          paymentRef: item.paymentRef,
          status: 'SUBMITTED' as const,
          resultCode: null,
        })),
      );
      writeFileSync(join(this.dropDir, file.fileName), csv, 'utf8');
      await this.files.save({ ...file, status: 'SUBMITTED', submittedAt: now });
      count += 1;
    }
    return count;
  }

  private async importResults(now: Date): Promise<number> {
    if (!existsSync(this.resultDir)) {
      return 0;
    }
    const resultFiles = readdirSync(this.resultDir).filter((name) => name.endsWith('.csv'));
    let processed = 0;
    for (const name of resultFiles) {
      const content = readFileSync(join(this.resultDir, name), 'utf8');
      const rows = this.codec.decode(content);
      for (const row of rows) {
        const item = await this.items.findByPayment(row.paymentRef);
        if (!item || row.status === 'SUBMITTED') {
          continue;
        }
        await this.items.save({
          ...item,
          rowStatus: row.status,
          resultCode: row.resultCode ?? null,
          resultReceivedAt: now,
        });
      }
      unlinkSync(join(this.resultDir, name));
      processed += 1;
    }
    if (processed > 0) {
      this.logger.log(`imported ${processed} NetCo result file(s)`);
    }
    return processed;
  }
}
