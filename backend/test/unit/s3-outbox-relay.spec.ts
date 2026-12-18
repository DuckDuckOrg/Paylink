import { jest } from '@jest/globals';
import type { OutboxEvent } from '@prisma/client';
import type { ConfigService } from '@nestjs/config';
import { InMemoryOutboxPublisher } from '../../apps/s3-payment-orchestration/src/outbox/in-memory-outbox-publisher.adapter';
import { OutboxEventFactory } from '../../apps/s3-payment-orchestration/src/outbox/outbox-event-factory.service';
import { OutboxPoller } from '../../apps/s3-payment-orchestration/src/outbox/outbox-poller.service';
import { OutboxService } from '../../apps/s3-payment-orchestration/src/outbox/outbox-service.service';
import { OutboxEventRepository } from '../../apps/s3-payment-orchestration/src/outbox/repositories/outbox-event.repository';
import { OutboxRelayWorker } from '../../apps/s3-payment-orchestration/src/outbox/workers/outbox-relay-worker.worker';
import { OutboxServiceAdapter } from '../../apps/s3-payment-orchestration/src/payments/adapters/outbox-service.adapter';

class FakeOutboxRepository extends OutboxEventRepository {
  rows: OutboxEvent[] = [];

  async create(data: Parameters<OutboxEventRepository['create']>[0]): Promise<OutboxEvent> {
    const row = {
      ...data,
      sequenceNo: BigInt(this.rows.length + 1),
      publishedAt: null,
    } as unknown as OutboxEvent;
    this.rows.push(row);
    return row;
  }

  async append(data: Parameters<OutboxEventRepository['append']>[0]): Promise<OutboxEvent> {
    return this.create(data);
  }

  async markFailed(eventId: string, attempts: number): Promise<void> {
    const row = this.rows.find((item) => item.eventId === eventId);
    if (row) Object.assign(row, { attempts, status: 'FAILED' });
  }

  async findPending(limit: number): Promise<OutboxEvent[]> {
    return this.rows.filter((row) => row.status === 'PENDING').slice(0, limit);
  }

  async markPublished(eventId: string, publishedAt: Date): Promise<void> {
    const row = this.rows.find((item) => item.eventId === eventId);
    if (row) Object.assign(row, { status: 'PUBLISHED', publishedAt });
  }

  async markAttempt(
    eventId: string,
    attempts: number,
    status: 'PENDING' | 'FAILED',
  ): Promise<void> {
    const row = this.rows.find((item) => item.eventId === eventId);
    if (row) Object.assign(row, { attempts, status });
  }
}

const config = {
  get: (key: string) =>
    key === 'kafkaTopics'
      ? { payments: 'paylink.payments', paymentResults: 'paylink.payment-results' }
      : undefined,
} as unknown as ConfigService;

function build() {
  const repository = new FakeOutboxRepository();
  const publisher = new InMemoryOutboxPublisher();
  const outbox = new OutboxService(repository, new OutboxEventFactory());
  const relay = new OutboxRelayWorker(new OutboxPoller(repository), publisher, outbox, config);
  return { repository, publisher, outbox, relay };
}

const append = (outbox: OutboxService, id: string) =>
  outbox.append({
    eventType: 'payment.settled',
    aggregateType: 'Payment',
    aggregateId: id,
    payload: { id },
  });

describe('S3-PAY-03 - S3 relays its own outbox', () => {
  it('publishes pending events in sequence order with the eventId header', async () => {
    const { repository, publisher, outbox, relay } = build();
    await append(outbox, 'pay-1');
    await append(outbox, 'pay-2');

    await expect(relay.relayOnce()).resolves.toBe(2);

    expect(publisher.published.map((message) => message.key)).toEqual(['pay-1', 'pay-2']);
    expect(publisher.published[0].topic).toBe('paylink.payments');
    expect(publisher.published[0].headers?.eventId).toBe(repository.rows[0].eventId);
    expect(repository.rows.every((row) => row.status === 'PUBLISHED')).toBe(true);
  });

  it('publishes a customer result to both topics but a state event once', async () => {
    const { publisher, outbox, relay } = build();
    await outbox.append({
      eventType: 'payment.completed',
      aggregateType: 'Payment',
      aggregateId: 'PL-1',
      payload: { paymentRef: 'PL-1', state: 'COMPLETED' },
    });
    await outbox.append({
      eventType: 'payment.funds_held',
      aggregateType: 'Payment',
      aggregateId: 'PL-1',
      payload: { paymentRef: 'PL-1', state: 'FUNDSHELD' },
    });

    await expect(relay.relayOnce()).resolves.toBe(2);

    expect(publisher.published.map((message) => message.topic)).toEqual([
      'paylink.payments',
      'paylink.payment-results',
      'paylink.payments',
    ]);
  });

  it('keeps the row pending and counts the attempt when publishing fails', async () => {
    const { repository, publisher, outbox, relay } = build();
    await append(outbox, 'pay-1');
    publisher.failNext = new Error('broker unavailable');

    await expect(relay.relayOnce()).resolves.toBe(0);

    expect(repository.rows[0].status).toBe('PENDING');
    expect(repository.rows[0].attempts).toBe(1);
  });

  it('marks the row FAILED once attempts reach the limit', async () => {
    const { repository, publisher, outbox, relay } = build();
    await append(outbox, 'pay-1');
    Object.assign(repository.rows[0], { attempts: 4 });
    publisher.failNext = new Error('broker unavailable');

    await relay.relayOnce();

    expect(repository.rows[0].status).toBe('FAILED');
    expect(repository.rows[0].attempts).toBe(5);
  });

  it('does not start the interval when the relay is disabled', () => {
    jest.useFakeTimers();
    try {
      const repository = new FakeOutboxRepository();
      const outbox = new OutboxService(repository, new OutboxEventFactory());
      const disabled = {
        get: (key: string) => (key === 'outboxRelayEnabled' ? false : undefined),
      } as unknown as ConfigService;
      const relay = new OutboxRelayWorker(
        new OutboxPoller(repository),
        new InMemoryOutboxPublisher(),
        outbox,
        disabled,
      );
      const run = jest.spyOn(relay, 'relayOnce').mockResolvedValue(0);

      relay.onApplicationBootstrap();
      jest.advanceTimersByTime(1000);

      expect(run).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('#74 - the outbox row keeps the occurredAt supplied by the port', async () => {
    const { repository, outbox } = build();
    const occurredAt = new Date('2026-12-17T12:00:00Z');

    await outbox.append({
      eventType: 'payment.analytics.recorded',
      aggregateType: 'PaymentAnalytics',
      aggregateId: 'PL-1',
      payload: {},
      occurredAt,
    });

    expect(repository.rows[0].occurredAt).toEqual(occurredAt);
  });

  it('#74 - an omitted occurredAt falls back to now', async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-17T12:00:00Z'));
      const { repository, outbox } = build();

      await append(outbox, 'pay-1');

      expect(repository.rows[0].occurredAt).toEqual(new Date('2026-12-17T12:00:00Z'));
    } finally {
      jest.useRealTimers();
    }
  });

  it('#74 - the payment outbox adapter forwards occurredAt', async () => {
    const repository = new FakeOutboxRepository();
    const adapter = new OutboxServiceAdapter(
      new OutboxService(repository, new OutboxEventFactory()),
    );
    const occurredAt = new Date('2026-12-17T12:00:00Z');

    await adapter.append({
      eventType: 'payment.analytics.recorded',
      aggregateType: 'PaymentAnalytics',
      aggregateId: 'PL-1',
      payload: {},
      occurredAt,
    });

    expect(repository.rows[0].occurredAt).toEqual(occurredAt);
  });
});
