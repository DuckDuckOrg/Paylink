import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { OutboxPoller } from '../outbox-poller.service';
import { OutboxPublisher } from '../outbox-publisher.port';
import { OutboxService } from '../outbox-service.service';

/** Payload fields removed after delivery or terminal failure; event metadata stays. */
const SENSITIVE_PAYLOAD_KEYS = ['otp'];

/**
 * Publishes S1 pending outbox rows to Kafka. At-least-once: publish may repeat
 * after crash before ack, so consumers dedupe by eventId.
 */
@Injectable()
export class OutboxRelayWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayWorker.name);
  private readonly topic: string;
  private readonly enabled: boolean;
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private readonly maxAttempts: number;
  private readonly leaseMs: number;
  private readonly workerId = randomUUID();
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopping = false;
  private ticks = 0;

  constructor(
    private readonly poller: OutboxPoller,
    private readonly publisher: OutboxPublisher,
    private readonly outbox: OutboxService,
    config: ConfigService,
  ) {
    const topics = config.get<Record<string, string>>('kafkaTopics');
    this.topic = topics?.notifications ?? 'paylink.notifications';
    this.enabled = config.get<boolean>('outboxRelayEnabled') ?? true;
    this.pollIntervalMs = Number(config.get('outboxPollIntervalMs') ?? 1000);
    this.batchSize = Number(config.get('outboxBatchSize') ?? 50);
    this.maxAttempts = Number(config.get('outboxMaxAttempts') ?? 5);
    this.leaseMs = Number(config.get('outboxLeaseMs') ?? Math.max(this.pollIntervalMs * 2, 30_000));
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) return;
    this.timer = setInterval(() => {
      void this.relayOnce().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`s1.outbox.tick_failed worker=${this.workerId} reason=${message}`);
      });
    }, this.pollIntervalMs);
  }

  onModuleDestroy(): void {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
  }

  async relayOnce(): Promise<number> {
    if (this.running || this.stopping) return 0;
    this.running = true;
    const claimToken = `${this.workerId}:${randomUUID()}`;
    try {
      const staleBefore = new Date(Date.now() - this.leaseMs);
      const recovered = await this.poller.recoverStale(staleBefore);
      if (recovered > 0) this.logger.warn(`s1.outbox.recovered_stale count=${recovered}`);
      const events = await this.poller.nextBatch(
        this.batchSize,
        this.maxAttempts,
        claimToken,
        new Date(),
      );
      let published = 0;
      for (const event of events) {
        if (this.stopping) break;
        const heartbeat = setInterval(
          () => {
            void this.outbox
              .renewLease(event.eventId, claimToken, new Date())
              .catch(() => undefined);
          },
          Math.max(250, Math.floor(this.leaseMs / 3)),
        );
        try {
          if (this.isExpired(event.payload)) {
            const marked = await this.outbox.markAttempt(
              event.eventId,
              this.maxAttempts,
              this.maxAttempts,
              claimToken,
              'expired_before_publish',
            );
            if (marked) await this.outbox.redactPayload(event.eventId, SENSITIVE_PAYLOAD_KEYS);
            this.logger.warn(`s1.outbox.expired eventId=${event.eventId} type=${event.eventType}`);
            continue;
          }
          await this.publishWithTimeout({
            topic: this.topic,
            key: event.aggregateId,
            value: event.payload,
            headers: { eventId: event.eventId, eventType: event.eventType },
          });
          const marked = await this.outbox.markPublished(event.eventId, claimToken);
          if (marked) {
            await this.outbox.redactPayload(event.eventId, SENSITIVE_PAYLOAD_KEYS);
            published += 1;
            this.logger.log(`s1.outbox.published eventId=${event.eventId} type=${event.eventType}`);
          }
        } catch (error) {
          const attempts = event.attempts + 1;
          const message = error instanceof Error ? error.message : String(error);
          const marked = await this.outbox.markAttempt(
            event.eventId,
            attempts,
            this.maxAttempts,
            claimToken,
            message,
          );
          const state = attempts >= this.maxAttempts ? 'terminal' : 'retryable';
          if (marked) {
            if (attempts >= this.maxAttempts)
              await this.outbox.redactPayload(event.eventId, SENSITIVE_PAYLOAD_KEYS);
            const line = `s1.outbox.publish_failed eventId=${event.eventId} attempts=${attempts} state=${state}`;
            if (state === 'terminal') this.logger.error(line);
            else this.logger.warn(line);
          }
        } finally {
          clearInterval(heartbeat);
        }
      }
      return published;
    } finally {
      this.running = false;
      this.ticks += 1;
      if (this.ticks % 30 === 0) await this.logStats();
    }
  }

  /** Counters by state plus the oldest pending age; no event payload is read. */
  private async logStats(): Promise<void> {
    try {
      const stats = await this.outbox.stats();
      this.logger.log(
        `s1.outbox.stats pending=${stats.pending} processing=${stats.processing} published=${stats.published} failed=${stats.failed} oldest_pending_age_ms=${stats.oldestPendingAgeMs}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`s1.outbox.stats_failed reason=${message}`);
    }
  }

  private isExpired(payload: unknown): boolean {
    if (!payload || typeof payload !== 'object') return false;
    const expiresAt = (payload as Record<string, unknown>).expiresAt;
    if (typeof expiresAt !== 'string') return false;
    const t = Date.parse(expiresAt);
    return Number.isFinite(t) && t <= Date.now();
  }

  private async publishWithTimeout(message: {
    topic: string;
    key: string;
    value: unknown;
    headers?: Record<string, string>;
  }): Promise<void> {
    const timeoutMs = Math.max(1000, Math.floor(this.leaseMs / 2));
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.publisher.publish(message),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('outbox_publish_timeout')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
