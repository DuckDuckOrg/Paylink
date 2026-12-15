import { jest } from '@jest/globals';
import type { OutboxEvent } from '@prisma/client';
import type { ConfigService } from '@nestjs/config';
import { InMemoryOutboxPublisher } from '../../apps/s5-biller-integration/src/outbox/in-memory-outbox-publisher.adapter';
import { OutboxPoller } from '../../apps/s5-biller-integration/src/outbox/outbox-poller.service';
import { OutboxService } from '../../apps/s5-biller-integration/src/outbox/outbox-service.service';
import { OutboxEventRepository } from '../../apps/s5-biller-integration/src/outbox/repositories/outbox-event.repository';
import { OutboxRelayWorker } from '../../apps/s5-biller-integration/src/outbox/workers/outbox-relay-worker.worker';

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
    key === 'kafkaTopics' ? { billerEvents: 'paylink.biller-events' } : undefined,
} as unknown as ConfigService;

function build() {
  const repository = new FakeOutboxRepository();
  const publisher = new InMemoryOutboxPublisher();
  const outbox = new OutboxService(repository);
  const relay = new OutboxRelayWorker(new OutboxPoller(repository), publisher, outbox, config);
  return { repository, publisher, relay };
}

const append = async (repository: FakeOutboxRepository, id: string) =>
  repository.create({
    eventId: id,
    eventType: 'biller.callback.received',
    aggregateType: 'BillerEvent',
    aggregateId: id,
    payload: { eventId: id },
    occurredAt: new Date('2026-12-11T08:00:00.000Z'),
    status: 'PENDING',
    attempts: 0,
  });

describe('S5 outbox relay - S5 publishes its own events', () => {
  it('publishes pending rows to the biller-events topic with the eventId header', async () => {
    const { repository, publisher, relay } = build();
    await append(repository, 'evt-1');
    await append(repository, 'evt-2');

    await expect(relay.relayOnce()).resolves.toBe(2);

    expect(publisher.published.map((message) => message.key)).toEqual(['evt-1', 'evt-2']);
    expect(publisher.published[0].topic).toBe('paylink.biller-events');
    expect(publisher.published[0].headers?.eventId).toBe('evt-1');
    expect(repository.rows.every((row) => row.status === 'PUBLISHED')).toBe(true);
  });

  it('keeps the row pending and counts the attempt when publishing fails', async () => {
    const { repository, publisher, relay } = build();
    await append(repository, 'evt-1');
    publisher.failNext = new Error('broker unavailable');

    await expect(relay.relayOnce()).resolves.toBe(0);

    expect(repository.rows[0].status).toBe('PENDING');
    expect(repository.rows[0].attempts).toBe(1);
  });

  it('marks the row FAILED once attempts reach the limit', async () => {
    const { repository, publisher, relay } = build();
    await append(repository, 'evt-1');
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
      const disabled = {
        get: (key: string) => (key === 'outboxRelayEnabled' ? false : undefined),
      } as unknown as ConfigService;
      const relay = new OutboxRelayWorker(
        new OutboxPoller(repository),
        new InMemoryOutboxPublisher(),
        new OutboxService(repository),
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
});
