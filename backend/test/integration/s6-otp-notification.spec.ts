import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s6-notification/src/database/prisma.service';
import { PrismaOtpNotificationRepository } from '../../apps/s6-notification/src/notifications/otp/otp-notification.repository';
import { OTP_CONSUMER } from '../../apps/s6-notification/src/notifications/otp/otp-notification.consumer';

const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;
jest.setTimeout(30_000);

describeDb('S6 OTP notification ledger on Postgres', () => {
  let prisma: PrismaService;
  let repository: PrismaOtpNotificationRepository;
  const eventIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService({ get: () => url } as unknown as ConfigService);
    repository = new PrismaOtpNotificationRepository(prisma);
  });

  afterEach(async () => {
    for (const eventId of eventIds.splice(0)) {
      const tasks = await prisma.notificationTask.findMany({
        where: { dedupKey: { startsWith: `otp:${eventId}:` } },
        select: { notificationId: true },
      });
      const ids = tasks.map((task) => task.notificationId);
      await prisma.notificationDelivery.deleteMany({ where: { notificationId: { in: ids } } });
      await prisma.notificationTask.deleteMany({ where: { notificationId: { in: ids } } });
      await prisma.processedEvent.deleteMany({ where: { eventId, consumer: OTP_CONSUMER } });
      await prisma.deadLetterEvent.deleteMany({ where: { eventId } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const eventId = (): string => {
    const id = randomUUID();
    eventIds.push(id);
    return id;
  };

  it('claims one attempt, then records SENT plus the processed event', async () => {
    const id = eventId();
    const ownerId = randomUUID();
    const first = await repository.begin(id, OTP_CONSUMER, 'SMS', 4, ownerId);
    expect(first.state).toBe('attempt');
    if (first.state !== 'attempt') return;

    await repository.markSent(first.claim, 'provider-1');

    const task = await prisma.notificationTask.findUniqueOrThrow({
      where: { notificationId: first.claim.notificationId },
    });
    expect(task.status).toBe('SENT');
    expect(task.ownerId).toBe(ownerId);
    expect(task.deliveredAt).toEqual(expect.any(Date));
    expect(
      await prisma.processedEvent.findUnique({
        where: { eventId_consumer: { eventId: id, consumer: OTP_CONSUMER } },
      }),
    ).not.toBeNull();
    expect(
      await prisma.notificationDelivery.count({
        where: { notificationId: first.claim.notificationId },
      }),
    ).toBe(1);

    await expect(repository.begin(id, OTP_CONSUMER, 'SMS', 4, ownerId)).resolves.toEqual({
      state: 'done',
    });
  });

  it('lets exactly one concurrent worker claim an event', async () => {
    const id = eventId();
    const ownerId = randomUUID();
    const results = await Promise.all([
      repository.begin(id, OTP_CONSUMER, 'SMS', 4, ownerId),
      repository.begin(id, OTP_CONSUMER, 'SMS', 4, ownerId),
    ]);

    expect(results.filter((result) => result.state === 'attempt')).toHaveLength(1);
    const task = await prisma.notificationTask.findUniqueOrThrow({
      where: { dedupKey: `otp:${id}:SMS` },
    });
    expect(task.attempts).toBe(1);
  });

  it('reaches a terminal UNDELIVERED state after the attempt budget', async () => {
    const id = eventId();
    const ownerId = randomUUID();
    const claim = await repository.begin(id, OTP_CONSUMER, 'SMS', 1, ownerId);
    expect(claim.state).toBe('attempt');
    if (claim.state !== 'attempt') return;
    await expect(repository.markFailed(claim.claim, 'PROVIDER_ERROR')).resolves.toEqual({
      terminal: true,
    });

    await expect(repository.begin(id, OTP_CONSUMER, 'SMS', 1, ownerId)).resolves.toEqual({
      state: 'done',
    });
    const task = await prisma.notificationTask.findUniqueOrThrow({
      where: { dedupKey: `otp:${id}:SMS` },
    });
    expect(task.status).toBe('UNDELIVERED');
  });

  it('records a rejected event without a payload', async () => {
    const id = eventId();
    await repository.recordDeadLetter({
      consumer: OTP_CONSUMER,
      topic: 'paylink.notifications',
      messageKey: id,
      eventId: id,
      reason: 'unsupported_schema_version',
    });

    const row = await prisma.deadLetterEvent.findFirstOrThrow({ where: { eventId: id } });
    expect(row.reason).toBe('unsupported_schema_version');
    expect(row).not.toHaveProperty('payload');
  });

  it('records an expired event as skipped without a send', async () => {
    const id = eventId();
    const ownerId = randomUUID();
    await repository.markSkipped(id, OTP_CONSUMER, 'SMS', 'EXPIRED', ownerId);

    const task = await prisma.notificationTask.findUniqueOrThrow({
      where: { dedupKey: `otp:${id}:SMS` },
    });
    expect(task.status).toBe('UNDELIVERED');
    expect(task.ownerId).toBe(ownerId);
    expect(
      await prisma.processedEvent.findUnique({
        where: { eventId_consumer: { eventId: id, consumer: OTP_CONSUMER } },
      }),
    ).not.toBeNull();
  });
});
