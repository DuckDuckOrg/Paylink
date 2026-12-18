import { jest } from '@jest/globals';
import type { NotificationTask } from '@prisma/client';
import { MockNotificationGateway } from '../../apps/s6-notification/src/notifications/adapters/mock-notification-gateway.adapter';
import { BackoffPolicy } from '../../apps/s6-notification/src/notifications/backoff-policy.service';
import { RetryHandler } from '../../apps/s6-notification/src/notifications/retry-handler.service';
import { SmsPushSender } from '../../apps/s6-notification/src/notifications/sms-push-sender.service';
import { TemplateRenderer } from '../../apps/s6-notification/src/notifications/template-renderer.service';
import { NotificationDispatcherWorker } from '../../apps/s6-notification/src/notifications/workers/notification-dispatcher.worker';

const makeTask = (overrides: Partial<NotificationTask> = {}): NotificationTask =>
  ({
    notificationId: '00000000-0000-4000-8000-000000000001',
    ownerId: '00000000-0000-4000-8000-000000000002',
    paymentRef: 'PL-2026-NOTIFY-1',
    eventId: null,
    eventKey: 'payment.result.COMPLETED',
    channel: 'SMS',
    dedupKey: 'event-1:SMS',
    status: 'PENDING',
    attempts: 0,
    nextDueAt: new Date('2026-12-18T10:00:00Z'),
    deliveredAt: null,
    createdAt: new Date('2026-12-18T09:59:00Z'),
    ...overrides,
  }) as NotificationTask;

describe('Hard Case 5 - notification delivery is independent of the payment', () => {
  const build = (task: NotificationTask) => {
    const tasks = [task];
    const deliveries: Array<Record<string, unknown>> = [];
    const taskRepo = {
      findDue: jest.fn(async (now: Date) =>
        tasks.filter((t) => t.status === 'PENDING' && t.nextDueAt <= now),
      ),
      save: jest.fn(async (saved: NotificationTask) => {
        const index = tasks.findIndex((t) => t.notificationId === saved.notificationId);
        tasks[index] = saved;
        return saved;
      }),
    };
    const deliveryRepo = {
      create: jest.fn(async (data: Record<string, unknown>) => deliveries.push(data)),
    };
    const gateway = new MockNotificationGateway();
    const dispatcher = new NotificationDispatcherWorker(
      taskRepo as never,
      deliveryRepo as never,
      new SmsPushSender(gateway, new TemplateRenderer()),
      new BackoffPolicy(),
      new RetryHandler(),
      { get: () => undefined } as never,
    );
    return { dispatcher, tasks, deliveries, gateway, taskRepo };
  };

  it('sends once and marks the task SENT without touching payment state', async () => {
    const h = build(makeTask());
    const now = new Date('2026-12-18T10:00:00Z');

    await expect(h.dispatcher.runOnce(now)).resolves.toBe(1);

    expect(h.tasks[0]).toMatchObject({ status: 'SENT', attempts: 1 });
    expect(h.deliveries).toHaveLength(1);
    expect(h.deliveries[0]).toMatchObject({ attemptNo: 1, providerStatus: 'SENT' });
    expect(h.gateway.sent[0]?.message).toContain('completed');
  });

  it('retries 3x with backoff, then marks UNDELIVERED while the task stays isolated', async () => {
    const h = build(makeTask());
    h.gateway.failuresRemaining = 3;

    let now = new Date('2026-12-18T10:00:00Z');
    await expect(h.dispatcher.runOnce(now)).resolves.toBe(0);
    expect(h.tasks[0]).toMatchObject({ status: 'PENDING', attempts: 1 });

    now = new Date(h.tasks[0]!.nextDueAt.getTime());
    await h.dispatcher.runOnce(now);
    expect(h.tasks[0]).toMatchObject({ status: 'PENDING', attempts: 2 });

    now = new Date(h.tasks[0]!.nextDueAt.getTime());
    await h.dispatcher.runOnce(now);
    expect(h.tasks[0]).toMatchObject({ status: 'UNDELIVERED', attempts: 3 });

    expect(h.deliveries.map((d) => d.providerStatus)).toEqual(['FAILED', 'FAILED', 'UNDELIVERED']);
    expect(h.taskRepo.save).toHaveBeenCalledTimes(3);
  });
});
