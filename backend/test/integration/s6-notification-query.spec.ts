import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import type { NotificationTask } from '@prisma/client';
import { PrismaService } from '../../apps/s6-notification/src/database/prisma.service';
import { NotificationQueryService } from '../../apps/s6-notification/src/notifications/notification-query-service.service';
import { PrismaNotificationTaskRepository } from '../../apps/s6-notification/src/notifications/repositories/notification-task.repository';
import { PrismaNotificationDeliveryRepository } from '../../apps/s6-notification/src/notifications/repositories/notification-delivery.repository';

const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;
jest.setTimeout(30_000);

describeDb('S6 notification query on Postgres', () => {
  let prisma: PrismaService;
  let service: NotificationQueryService;
  const createdIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService({ get: () => url } as unknown as ConfigService);
    service = new NotificationQueryService(
      new PrismaNotificationTaskRepository(prisma),
      new PrismaNotificationDeliveryRepository(prisma),
    );
  });

  afterEach(async () => {
    const ids = createdIds.splice(0);
    await prisma.notificationDelivery.deleteMany({
      where: { notificationId: { in: ids } },
    });
    await prisma.notificationTask.deleteMany({ where: { notificationId: { in: ids } } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const owner = (): string => randomUUID();

  const seed = async (
    ownerId: string,
    overrides: Partial<NotificationTask> = {},
  ): Promise<NotificationTask> => {
    const task = await prisma.notificationTask.create({
      data: {
        ownerId,
        eventKey: 'payment.result',
        channel: 'SMS',
        dedupKey: randomUUID(),
        status: 'PENDING',
        attempts: 0,
        nextDueAt: new Date('2026-12-04T18:00:00Z'),
        createdAt: new Date('2026-12-04T18:00:00Z'),
        ...overrides,
      },
    });
    createdIds.push(task.notificationId);
    return task;
  };

  const customer = (actorId: string) => ({ actorId, actorType: 'CUSTOMER' as const });

  it('S6-NOTIFY-01 - returns only the owner tasks from Postgres', async () => {
    const mine = owner();
    const foreign = owner();
    const mineTasks = [await seed(mine), await seed(mine)];
    const foreignTask = await seed(foreign);

    const page = await service.list(customer(mine), { limit: 25 } as never);

    expect(page.items.map((item) => item.notificationId).sort()).toEqual(
      mineTasks.map((task) => task.notificationId).sort(),
    );
    expect(page.items.map((item) => item.notificationId)).not.toContain(foreignTask.notificationId);
  });

  it('S6-NOTIFY-01 - walks two pages across an equal-createdAt boundary', async () => {
    const mine = owner();
    const shared = new Date('2026-12-04T18:00:00Z');
    await seed(mine, { createdAt: shared });
    await seed(mine, { createdAt: shared });
    await seed(mine, { createdAt: new Date('2026-12-04T17:00:00Z') });

    const first = await service.list(customer(mine), { limit: 1 } as never);
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toEqual(expect.any(String));

    // The second page starts on the other row with the same createdAt.
    const second = await service.list(customer(mine), {
      limit: 1,
      cursor: first.nextCursor,
    } as never);
    expect(second.items).toHaveLength(1);
    expect(second.items[0].notificationId).not.toBe(first.items[0].notificationId);

    const third = await service.list(customer(mine), {
      limit: 1,
      cursor: second.nextCursor,
    } as never);

    const ids = [...first.items, ...second.items, ...third.items].map(
      (item) => item.notificationId,
    );
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(third.nextCursor).toBeNull();
  });

  it('S6-NOTIFY-01 - filters status in SQL', async () => {
    const mine = owner();
    await seed(mine, { status: 'SENT' });
    await seed(mine, { status: 'PENDING' });

    const page = await service.list(customer(mine), { status: 'SENT', limit: 25 } as never);

    expect(page.items).toHaveLength(1);
    expect(page.items[0].status).toBe('SENT');
  });

  it('S6-NOTIFY-02 - reads the owned task with deliveries ordered by attempt', async () => {
    const mine = owner();
    const task = await seed(mine);
    for (const attemptNo of [2, 1]) {
      await prisma.notificationDelivery.create({
        data: {
          notificationId: task.notificationId,
          channel: 'SMS',
          attemptNo,
          providerStatus: 'ACCEPTED',
          attemptedAt: new Date('2026-12-04T18:00:00Z'),
        },
      });
    }

    const view = await service.get(task.notificationId, customer(mine));

    expect(view.deliveries.map((delivery) => delivery.attemptNo)).toEqual([1, 2]);
    expect(Object.keys(view.deliveries[0]).sort()).toEqual([
      'attemptNo',
      'attemptedAt',
      'deliveredAt',
      'deliveryId',
      'errorCode',
      'providerStatus',
    ]);
  });

  it('S6-NOTIFY-02 - another owner is 404', async () => {
    const foreign = owner();
    const task = await seed(foreign);

    await expect(service.get(task.notificationId, customer(owner()))).rejects.toMatchObject({
      status: 404,
    });
  });

  it('S6-NOTIFY-02 - a malformed UUID is 404 before touching Postgres', async () => {
    await expect(service.get('n-1', customer(owner()))).rejects.toMatchObject({ status: 404 });
  });
});
