import type { ConfigService } from '@nestjs/config';
import type { Prisma, ReconProjection } from '@prisma/client';
import { InMemoryMessageConsumer } from '../../apps/s7-reconciliation/src/messaging/in-memory-message-consumer.adapter';
import {
  PaymentAnalyticsRepository,
  ReconProjectionEvent,
} from '../../apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository';
import { ReconProjectionConsumer } from '../../apps/s7-reconciliation/src/admin-analytics/workers/recon-projection.consumer';
import { PaymentAnalyticsRow } from '../../apps/s7-reconciliation/src/admin-analytics/domain/payment-analytics-row';

class FakeAnalyticsRepository extends PaymentAnalyticsRepository {
  readonly rows: ReconProjectionEvent[] = [];
  readonly claims = new Set<string>();

  async aggregateDaily(): Promise<{
    rows: PaymentAnalyticsRow[];
    asOf: Date | null;
    lagSeconds: number | null;
  }> {
    return { rows: [], asOf: null, lagSeconds: null };
  }

  async findById(): Promise<ReconProjection | null> {
    return null;
  }

  async append(event: ReconProjectionEvent): Promise<void> {
    this.rows.push(event);
  }

  async appendOnce(event: ReconProjectionEvent, consumer: string): Promise<boolean> {
    const claim = `${consumer}:${event.eventId}`;
    if (this.claims.has(claim)) {
      return false;
    }
    this.claims.add(claim);
    this.rows.push(event);
    return true;
  }

  async findRange(): Promise<ReconProjectionEvent[]> {
    return this.rows;
  }
}

const config = {
  get: (key: string) => (key === 'kafkaTopics' ? { payments: 'paylink.payments' } : undefined),
} as unknown as ConfigService;

function build() {
  const repository = new FakeAnalyticsRepository();
  const consumer = new InMemoryMessageConsumer();
  const worker = new ReconProjectionConsumer(consumer, repository, config);
  return { repository, consumer, worker };
}

const message = {
  topic: 'paylink.payments',
  key: 'PL-1',
  value: { paymentRef: 'PL-1', state: 'Completed' } as Prisma.InputJsonValue,
  headers: {
    eventId: '5a2e6c8e-1d1a-4a5e-9d4b-111111111111',
    eventType: 'payment.completed',
    aggregateType: 'Payment',
    aggregateId: 'PL-1',
    occurredAt: '2026-12-11T08:00:00.000Z',
  },
};

describe('S7-ANALYTICS-01 - projection is built from events once', () => {
  it('subscribes the reconciliation group to the payments topic', async () => {
    const { consumer, worker } = build();

    await worker.onApplicationBootstrap();

    expect(consumer.subscriptions).toEqual([
      { topic: 'paylink.payments', groupId: 's7-reconciliation' },
    ]);
  });

  it('appends one projection row with the event headers', async () => {
    const { repository, worker } = build();

    await worker.handle(message);

    expect(repository.rows).toHaveLength(1);
    expect(repository.rows[0].aggregateType).toBe('Payment');
    expect(repository.rows[0].aggregateId).toBe('PL-1');
    expect(repository.rows[0].eventType).toBe('payment.completed');
    expect(repository.rows[0].occurredAt.toISOString()).toBe(message.headers.occurredAt);
  });

  it('ignores a redelivered event instead of counting it twice', async () => {
    const { repository, worker } = build();

    await worker.handle(message);
    await worker.handle(message);

    expect(repository.rows).toHaveLength(1);
  });

  it('ignores a message without an eventId header', async () => {
    const { repository, worker } = build();

    await worker.handle({ ...message, headers: {} });

    expect(repository.rows).toHaveLength(0);
  });

  it('stores biller ids as canonical lowercase UUIDs', async () => {
    const { repository, worker } = build();
    const upper = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';

    await worker.handle({ ...message, value: { billerId: upper } });

    expect((repository.rows[0].payload as { billerId: string }).billerId).toBe(upper.toLowerCase());
  });
});
