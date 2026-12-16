import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s1-access-security/src/database/prisma.service';
import { PrismaOutboxEventRepository } from '../../apps/s1-access-security/src/outbox/repositories/outbox-event.repository';
import { OutboxService } from '../../apps/s1-access-security/src/outbox/outbox-service.service';
import { OutboxPoller } from '../../apps/s1-access-security/src/outbox/outbox-poller.service';
import {
  OutboxPublisher,
  type BrokerMessage,
} from '../../apps/s1-access-security/src/outbox/outbox-publisher.port';
import { OutboxRelayWorker } from '../../apps/s1-access-security/src/outbox/workers/outbox-relay-worker.worker';
import { PrismaAuthStepUpTokenRepository } from '../../apps/s1-access-security/src/auth-rbac/repositories/auth-step-up-token.repository';
import { StepUpPolicy } from '../../apps/s1-access-security/src/auth-rbac/step-up-policy.service';
import { TokenService } from '../../apps/s1-access-security/src/auth-rbac/token-service.service';
import { OtpChallengeService } from '../../apps/s1-access-security/src/auth-rbac/otp-challenge-service.service';
import { OtpEventPublisher } from '../../apps/s1-access-security/src/auth-rbac/ports/otp-event-publisher.port';
import {
  PrismaUnitOfWork,
  PrismaAuthTransaction,
} from '../../apps/s1-access-security/src/auth-rbac/repositories/prisma-unit-of-work';
import { PrismaAuthOtpChallengeRepository } from '../../apps/s1-access-security/src/auth-rbac/repositories/auth-otp-challenge.repository';
import { PrismaAuthAuditRepository } from '../../apps/s1-access-security/src/auth-rbac/repositories/auth-audit.repository';
import { OutboxOtpEventPublisher } from '../../apps/s1-access-security/src/auth-rbac/adapters/outbox-otp-event-publisher.adapter';

class FailingOtpPublisher extends OtpEventPublisher {
  async publishOtpRequested(): Promise<void> {
    throw new Error('outbox down');
  }
}

class RecordingPublisher extends OutboxPublisher {
  readonly published: string[] = [];
  async publish(message: BrokerMessage): Promise<void> {
    this.published.push(message.headers?.eventId ?? '');
  }
}

const workerConfig = {
  get: (key: string) =>
    ({
      kafkaTopics: { notifications: 'test.notifications' },
      outboxRelayEnabled: false,
      outboxPollIntervalMs: 1000,
      outboxBatchSize: 50,
      outboxMaxAttempts: 3,
      outboxLeaseMs: 30_000,
    })[key],
} as unknown as ConfigService;

const url = process.env.INTEGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
const describeDb = process.env.INTEGRATION_DATABASE_URL ? describe : describe.skip;
jest.setTimeout(30_000);

describeDb('S1 outbox + step-up Postgres guarantees', () => {
  let prisma: PrismaService;
  let outboxRepo: PrismaOutboxEventRepository;
  let outbox: OutboxService;
  let stepUpRepo: PrismaAuthStepUpTokenRepository;
  let stepUp: StepUpPolicy;

  beforeAll(async () => {
    prisma = new PrismaService({
      get: (k: string) => (k === 'databaseUrl' ? url : undefined),
    } as unknown as ConfigService);
    await prisma.$connect();
    outboxRepo = new PrismaOutboxEventRepository(prisma);
    outbox = new OutboxService(outboxRepo);
    stepUpRepo = new PrismaAuthStepUpTokenRepository(prisma);
    stepUp = new StepUpPolicy(
      new TokenService({
        get: (k: string) =>
          k === 'betterAuthSecret' ? 'test-secret-test-secret-test-secret' : undefined,
      } as unknown as ConfigService),
      stepUpRepo,
    );
    await prisma.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS s1_access');
  });

  beforeEach(async () => {
    await prisma.outboxEvent.deleteMany();
    await prisma.authStepUpToken.deleteMany();
  });

  afterAll(async () => {
    await prisma.outboxEvent.deleteMany();
    await prisma.authStepUpToken.deleteMany();
    await prisma.$disconnect();
  });

  it('outbox append commits with enclosing tx', async () => {
    const eventId = randomUUID();
    await prisma.$transaction(async (tx) => {
      await outbox.append(
        {
          eventId,
          eventType: 'auth.otp.requested',
          aggregateType: 'OtpChallenge',
          aggregateId: 'c1',
          payload: { eventId, challengeId: 'c1' },
          occurredAt: new Date(),
        },
        tx as any,
      );
    });
    const row = await prisma.outboxEvent.findUnique({ where: { eventId } });
    expect(row?.status).toBe('PENDING');
  });

  it('outbox append rolls back with enclosing tx', async () => {
    const eventId = randomUUID();
    await expect(
      prisma.$transaction(async (tx) => {
        await outbox.append(
          {
            eventId,
            eventType: 'auth.otp.requested',
            aggregateType: 'OtpChallenge',
            aggregateId: 'c1',
            payload: { eventId },
            occurredAt: new Date(),
          },
          tx as any,
        );
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const row = await prisma.outboxEvent.findUnique({ where: { eventId } });
    expect(row).toBeNull();
  });

  it('event ids stay unique across multiple events for same challenge', async () => {
    const challengeId = 'challenge-1';
    await prisma.$transaction(async (tx) => {
      await outbox.append(
        {
          eventId: randomUUID(),
          eventType: 'auth.otp.requested',
          aggregateType: 'OtpChallenge',
          aggregateId: challengeId,
          payload: { challengeId, n: 1 },
          occurredAt: new Date(),
        },
        tx as any,
      );
      await outbox.append(
        {
          eventId: randomUUID(),
          eventType: 'auth.otp.requested',
          aggregateType: 'OtpChallenge',
          aggregateId: challengeId,
          payload: { challengeId, n: 2 },
          occurredAt: new Date(),
        },
        tx as any,
      );
    });
    const rows = await prisma.outboxEvent.findMany({ where: { aggregateId: challengeId } });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.eventId)).size).toBe(2);
  });

  it('concurrent workers cannot claim same event', async () => {
    const eventId = randomUUID();
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c2',
      payload: { eventId },
      occurredAt: new Date(),
    });
    const [a, b] = await Promise.all([
      outboxRepo.claimPending(10, 5, 'worker-a', new Date()),
      outboxRepo.claimPending(10, 5, 'worker-b', new Date()),
    ]);
    const claimedIds = [...a, ...b].map((r) => r.eventId);
    expect(claimedIds.filter((id) => id === eventId)).toHaveLength(1);
  });

  it('stale processing recovered only after lease expiry', async () => {
    const eventId = randomUUID();
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c3',
      payload: { eventId },
      occurredAt: new Date(),
    });
    const claimedAt = new Date();
    await outboxRepo.claimPending(10, 5, 'worker-a', claimedAt);
    const recoveredEarly = await outboxRepo.recoverStaleProcessing(
      new Date(claimedAt.getTime() - 1),
    ); // lease not expired
    expect(recoveredEarly).toBe(0);
    const recovered = await outboxRepo.recoverStaleProcessing(
      new Date(claimedAt.getTime() + 60_000),
    );
    expect(recovered).toBe(1);
    const row = await prisma.outboxEvent.findUnique({ where: { eventId } });
    expect(row?.status).toBe('PENDING');
  });

  it('publish failure increments attempts and terminal-fails at max', async () => {
    const eventId = randomUUID();
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c4',
      payload: { eventId },
      occurredAt: new Date(),
    });
    await outboxRepo.claimPending(10, 2, 'worker-a', new Date());
    await outbox.markAttempt(eventId, 1, 2, 'worker-a', 'err1');
    let row = await prisma.outboxEvent.findUnique({ where: { eventId } });
    expect(row?.status).toBe('PENDING');
    expect(row?.attempts).toBe(1);
    await outboxRepo.claimPending(10, 2, 'worker-b', new Date());
    await outbox.markAttempt(eventId, 2, 2, 'worker-b', 'err2');
    row = await prisma.outboxEvent.findUnique({ where: { eventId } });
    expect(row?.status).toBe('FAILED');
    expect(row?.attempts).toBe(2);
  });

  it('step-up token consumed once under concurrency', async () => {
    const actorId = randomUUID();
    const sessionId = randomUUID();
    const issued = await stepUp.issue(
      { actorId, actorType: 'STAFF', sessionId },
      'REFUND_APPROVE',
      new Date(),
    );
    const [a, b] = await Promise.allSettled([
      stepUp.verify(issued.token, 'REFUND_APPROVE', { actorId, sessionId }, new Date()),
      stepUp.verify(issued.token, 'REFUND_APPROVE', { actorId, sessionId }, new Date()),
    ]);
    const ok = [a, b].filter((r) => r.status === 'fulfilled').length;
    const bad = [a, b].filter((r) => r.status === 'rejected').length;
    expect(ok).toBe(1);
    expect(bad).toBe(1);
  });

  it('step-up rejects mismatched actor/session/action', async () => {
    const actorId = randomUUID();
    const sessionId = randomUUID();
    const issued = await stepUp.issue(
      { actorId, actorType: 'STAFF', sessionId },
      'REFUND_APPROVE',
      new Date(),
    );
    await expect(
      stepUp.verify(
        issued.token,
        'REFUND_APPROVE',
        { actorId: randomUUID(), sessionId },
        new Date(),
      ),
    ).rejects.toBeTruthy();
    // mismatch throws before consume.
    const issued2 = await stepUp.issue(
      { actorId, actorType: 'STAFF', sessionId },
      'REFUND_APPROVE',
      new Date(),
    );
    await expect(
      stepUp.verify(
        issued2.token,
        'REFUND_APPROVE',
        { actorId, sessionId: randomUUID() },
        new Date(),
      ),
    ).rejects.toBeTruthy();
    await expect(
      stepUp.verify(issued2.token, 'OTHER', { actorId, sessionId }, new Date()),
    ).rejects.toBeTruthy();
    await expect(
      stepUp.verify(issued2.token, 'REFUND_APPROVE', { actorId, sessionId }, new Date()),
    ).resolves.toBeTruthy();
  });

  it('an active renewal prevents recovery of a legitimate in-flight publication', async () => {
    const eventId = randomUUID();
    const claimedAt = new Date();
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c5',
      payload: { eventId },
      occurredAt: claimedAt,
    });
    await outboxRepo.claimPending(10, 5, 'worker-a', claimedAt);
    await expect(
      outbox.renewLease(eventId, 'worker-a', new Date(claimedAt.getTime() + 20_000)),
    ).resolves.toBe(true);
    await expect(
      outboxRepo.recoverStaleProcessing(new Date(claimedAt.getTime() + 10_000)),
    ).resolves.toBe(0);
    await expect(
      outboxRepo.recoverStaleProcessing(new Date(claimedAt.getTime() + 31_000)),
    ).resolves.toBe(1);
  });

  it('a stale worker cannot overwrite a newer claim after lease expiry', async () => {
    const eventId = randomUUID();
    const old = new Date(Date.now() - 60_000);
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c6',
      payload: { eventId },
      occurredAt: old,
    });
    await outboxRepo.claimPending(10, 5, 'worker-a', old);
    await expect(outboxRepo.recoverStaleProcessing(new Date())).resolves.toBe(1);
    await outboxRepo.claimPending(10, 5, 'worker-b', new Date());
    await expect(outbox.markPublished(eventId, 'worker-a')).resolves.toBe(false);
    await expect(outbox.markPublished(eventId, 'worker-b')).resolves.toBe(true);
    const row = await prisma.outboxEvent.findUnique({ where: { eventId } });
    expect(row?.status).toBe('PUBLISHED');
    expect(row?.claimToken).toBeNull();
  });

  it('redaction removes the OTP but keeps the event metadata', async () => {
    const eventId = randomUUID();
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c7',
      payload: {
        eventId,
        challengeId: 'c7',
        actorId: randomUUID(),
        otp: '123456',
        expiresAt: new Date().toISOString(),
      },
      occurredAt: new Date(),
    });
    await outboxRepo.claimPending(10, 5, 'worker-a', new Date());
    await expect(outbox.markPublished(eventId, 'worker-a')).resolves.toBe(true);
    await expect(outbox.redactPayload(eventId, ['otp'])).resolves.toBe(true);
    const payload = (await prisma.outboxEvent.findUniqueOrThrow({ where: { eventId } }))
      .payload as Record<string, unknown>;
    expect(payload.otp).toBeUndefined();
    expect(payload.challengeId).toBe('c7');
    expect(payload.eventId).toBe(eventId);
  });

  it('an expired OTP event is terminally failed, redacted and never published', async () => {
    const eventId = randomUUID();
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c8',
      payload: {
        eventId,
        challengeId: 'c8',
        otp: '654321',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      },
      occurredAt: new Date(),
    });
    const publisher = new RecordingPublisher();
    const worker = new OutboxRelayWorker(
      new OutboxPoller(outboxRepo),
      publisher,
      outbox,
      workerConfig,
    );
    await expect(worker.relayOnce()).resolves.toBe(0);
    expect(publisher.published).toEqual([]);
    const row = await prisma.outboxEvent.findUniqueOrThrow({ where: { eventId } });
    expect(row.status).toBe('FAILED');
    expect(row.attempts).toBe(3);
    expect(row.lastError).toBe('expired_before_publish');
    expect((row.payload as Record<string, unknown>).otp).toBeUndefined();
  });

  it('the relay publishes a live event once and marks it PUBLISHED', async () => {
    const eventId = randomUUID();
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c9',
      payload: {
        eventId,
        challengeId: 'c9',
        otp: '111222',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      occurredAt: new Date(),
    });
    const publisher = new RecordingPublisher();
    const worker = new OutboxRelayWorker(
      new OutboxPoller(outboxRepo),
      publisher,
      outbox,
      workerConfig,
    );
    await expect(worker.relayOnce()).resolves.toBe(1);
    expect(publisher.published).toEqual([eventId]);
    const row = await prisma.outboxEvent.findUniqueOrThrow({ where: { eventId } });
    expect(row.status).toBe('PUBLISHED');
    expect((row.payload as Record<string, unknown>).otp).toBeUndefined();
  });

  it('reports outbox counters and the oldest pending age', async () => {
    const eventId = randomUUID();
    const occurredAt = new Date(Date.now() - 5000);
    await outbox.append({
      eventId,
      eventType: 'auth.otp.requested',
      aggregateType: 'OtpChallenge',
      aggregateId: 'c10',
      payload: { eventId },
      occurredAt,
    });

    const before = await outbox.stats(new Date());
    expect(before).toMatchObject({ pending: 1, processing: 0, published: 0, failed: 0 });
    expect(before.oldestPendingAgeMs).toBeGreaterThanOrEqual(5000);

    await outboxRepo.claimPending(10, 5, 'worker-a', new Date());
    const claimed = await outbox.stats(new Date());
    expect(claimed).toMatchObject({ pending: 0, processing: 1 });
  });

  describe('real OTP challenge creation path', () => {
    const secretConfig = {
      get: (k: string) =>
        k === 'betterAuthSecret' ? 'test-secret-test-secret-test-secret' : undefined,
    } as unknown as ConfigService;
    const tokens = new TokenService(secretConfig);
    let challenges: PrismaAuthOtpChallengeRepository;
    let audit: PrismaAuthAuditRepository;
    let uow: PrismaUnitOfWork;

    beforeAll(() => {
      challenges = new PrismaAuthOtpChallengeRepository(prisma);
      audit = new PrismaAuthAuditRepository(prisma);
      uow = new PrismaUnitOfWork(prisma);
    });

    const input = (actorId: string) => ({
      actorId,
      purpose: 'LOGIN' as const,
      channel: 'SMS' as const,
      actorType: 'CUSTOMER' as const,
      actorLabel: 'otp-test@example.test',
    });

    it('challenge, outbox event and audit commit together', async () => {
      const actorId = randomUUID();
      const service = new OtpChallengeService(
        challenges,
        tokens,
        new OutboxOtpEventPublisher(outbox),
        audit,
        uow,
      );
      const { challenge, otp } = await service.start(input(actorId));

      await expect(
        prisma.authOtpChallenge.findUnique({ where: { challengeId: challenge.challengeId } }),
      ).resolves.toMatchObject({ actorId });
      const events = await prisma.outboxEvent.findMany({
        where: { aggregateId: challenge.challengeId },
      });
      expect(events).toHaveLength(1);
      expect((events[0].payload as Record<string, unknown>).otp).toBe(otp);
      expect(events[0].eventId).not.toBe(challenge.challengeId);
      expect(await prisma.auditRecord.count({ where: { actorId } })).toBe(1);

      await prisma.auditRecord.deleteMany({ where: { actorId } });
      await prisma.authOtpChallenge.deleteMany({ where: { actorId } });
      await prisma.outboxEvent.deleteMany({ where: { aggregateId: challenge.challengeId } });
    });

    it('publisher failure rolls back the challenge and the audit row', async () => {
      const actorId = randomUUID();
      const service = new OtpChallengeService(
        challenges,
        tokens,
        new FailingOtpPublisher(),
        audit,
        uow,
      );
      await expect(service.start(input(actorId))).rejects.toThrow('outbox down');

      expect(await prisma.authOtpChallenge.count({ where: { actorId } })).toBe(0);
      expect(await prisma.auditRecord.count({ where: { actorId } })).toBe(0);
    });

    it('an outbox insert failure rolls back challenge creation in the same transaction', async () => {
      const challengeId = randomUUID();
      const actorId = randomUUID();
      await expect(
        uow.run(async (tx) => {
          await challenges.create(
            {
              challengeId,
              actorId,
              purpose: 'LOGIN',
              action: null,
              sessionId: null,
              channel: 'SMS',
              otpHash: 'a'.repeat(64),
              expiresAt: new Date(Date.now() + 60_000),
              consumedAt: null,
              failedAttempts: 0,
              createdAt: new Date(),
            },
            tx,
          );
          await outbox.append(
            {
              eventId: randomUUID(),
              eventType: 'x'.repeat(100),
              aggregateType: 'OtpChallenge',
              aggregateId: challengeId,
              payload: {},
              occurredAt: new Date(),
            },
            (tx as PrismaAuthTransaction).client,
          );
        }),
      ).rejects.toBeTruthy();
      expect(await prisma.authOtpChallenge.findUnique({ where: { challengeId } })).toBeNull();
    });

    it('a challenge creation failure leaves no outbox event', async () => {
      const challengeId = randomUUID();
      const actorId = randomUUID();
      const existing = {
        challengeId,
        actorId,
        purpose: 'LOGIN' as const,
        action: null,
        sessionId: null,
        channel: 'SMS' as const,
        otpHash: 'a'.repeat(64),
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
        failedAttempts: 0,
        createdAt: new Date(),
      };
      await challenges.create(existing);

      const eventId = randomUUID();
      await expect(
        uow.run(async (tx) => {
          await outbox.append(
            {
              eventId,
              eventType: 'auth.otp.requested',
              aggregateType: 'OtpChallenge',
              aggregateId: challengeId,
              payload: { eventId },
              occurredAt: new Date(),
            },
            (tx as PrismaAuthTransaction).client,
          );
          await challenges.create(existing, tx); // duplicate primary key
        }),
      ).rejects.toBeTruthy();

      expect(await prisma.outboxEvent.findUnique({ where: { eventId } })).toBeNull();
      await prisma.authOtpChallenge.deleteMany({ where: { challengeId } });
    });

    it('an explicit rollback leaves neither the challenge nor the event', async () => {
      const challengeId = randomUUID();
      const actorId = randomUUID();
      const eventId = randomUUID();
      await expect(
        uow.run(async (tx) => {
          await challenges.create(
            {
              challengeId,
              actorId,
              purpose: 'LOGIN',
              action: null,
              sessionId: null,
              channel: 'SMS',
              otpHash: 'a'.repeat(64),
              expiresAt: new Date(Date.now() + 60_000),
              consumedAt: null,
              failedAttempts: 0,
              createdAt: new Date(),
            },
            tx,
          );
          await outbox.append(
            {
              eventId,
              eventType: 'auth.otp.requested',
              aggregateType: 'OtpChallenge',
              aggregateId: challengeId,
              payload: { eventId },
              occurredAt: new Date(),
            },
            (tx as PrismaAuthTransaction).client,
          );
          throw new Error('explicit rollback');
        }),
      ).rejects.toThrow('explicit rollback');
      expect(await prisma.authOtpChallenge.findUnique({ where: { challengeId } })).toBeNull();
      expect(await prisma.outboxEvent.findUnique({ where: { eventId } })).toBeNull();
    });
  });

  it('step-up rejects expired and revoked tokens', async () => {
    const actorId = randomUUID();
    const sessionId = randomUUID();
    const expired = await stepUp.issue(
      { actorId, actorType: 'STAFF', sessionId },
      'REFUND_APPROVE',
      new Date(Date.now() - 600_000),
    );
    await expect(
      stepUp.verify(expired.token, 'REFUND_APPROVE', { actorId, sessionId }, new Date()),
    ).rejects.toBeTruthy();

    const revoked = await stepUp.issue(
      { actorId, actorType: 'STAFF', sessionId },
      'REFUND_APPROVE',
      new Date(),
    );
    await stepUp.revokeOpen(actorId, sessionId, 'REFUND_APPROVE', new Date());
    await expect(
      stepUp.verify(revoked.token, 'REFUND_APPROVE', { actorId, sessionId }, new Date()),
    ).rejects.toBeTruthy();
  });
});
