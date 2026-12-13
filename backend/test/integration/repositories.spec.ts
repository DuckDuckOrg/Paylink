import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService as S1Prisma } from '../../apps/s1-access-security/src/database/prisma.service';
import { PrismaSessionRepository } from '../../apps/s1-access-security/src/auth-rbac/repositories/session.repository';
import { PrismaService as S2Prisma } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaCustomerRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/customer.repository';
import { PrismaService as S3Prisma } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { PrismaOutboxEventRepository } from '../../apps/s3-payment-orchestration/src/outbox/repositories/outbox-event.repository';
import { PrismaService as S4Prisma } from '../../apps/s4-fraud-risk/src/database/prisma.service';
import { PrismaLimitRuleRepository } from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/limit-rule.repository';
import { PrismaService as S5Prisma } from '../../apps/s5-biller-integration/src/database/prisma.service';
import { PrismaBillerRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller.repository';
import { PrismaService as S6Prisma } from '../../apps/s6-notification/src/database/prisma.service';
import { PrismaNotificationTaskRepository } from '../../apps/s6-notification/src/notifications/repositories/notification-task.repository';
import { PrismaService as S7Prisma } from '../../apps/s7-reconciliation/src/database/prisma.service';
import { PrismaSettlementRecordRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/settlement-record.repository';

/**
 * F1 acceptance: one real round-trip per service against a migrated Postgres.
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration
 * Every service must be migrated first; they share `public._prisma_migrations`.
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

// A real database engine may need longer than the 5s default on first connect.
jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;
const now = () => new Date();
const unique = () => `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;

describeDb('F1 - typed repositories on Postgres', () => {
  it('S1 persists and reads a session through PrismaSessionRepository', async () => {
    const prisma = new S1Prisma(config);
    const repository = new PrismaSessionRepository(prisma);
    const userId = randomUUID();
    const sessionId = randomUUID();
    const stamp = now();

    try {
      await prisma.user.create({
        data: {
          id: userId,
          name: 'F1 Session Owner',
          email: `f1-${unique()}@example.test`,
          emailVerified: false,
          createdAt: stamp,
          updatedAt: stamp,
        },
      });
      await repository.create({
        id: sessionId,
        token: `f1-${unique()}`,
        expiresAt: new Date(stamp.getTime() + 60_000),
        createdAt: stamp,
        updatedAt: stamp,
        user: { connect: { id: userId } },
      });

      await expect(repository.findById(sessionId)).resolves.toMatchObject({
        id: sessionId,
        userId,
      });
      await expect(repository.findMany({ where: { userId } })).resolves.toHaveLength(1);
    } finally {
      await prisma.session.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
      await prisma.$disconnect();
    }
  });

  it('S2 persists and reads a customer through PrismaCustomerRepository', async () => {
    const prisma = new S2Prisma(config);
    const repository = new PrismaCustomerRepository(prisma);
    const phone = `+2011${Date.now().toString().slice(-8)}`;

    try {
      const created = await repository.create({
        phone,
        fullName: 'F1 Customer',
        nationalIdHash: 'a'.repeat(64),
        verificationTier: 'BASIC',
        accountStatus: 'ACTIVE',
      });

      await expect(repository.findById(created.customerId)).resolves.toMatchObject({
        customerId: created.customerId,
        phone,
      });
    } finally {
      await prisma.customer.deleteMany({ where: { phone } });
      await prisma.$disconnect();
    }
  });

  it('S3 writes, finds and publishes an outbox row through PrismaOutboxEventRepository', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaOutboxEventRepository(prisma);
    const eventId = randomUUID();

    try {
      await repository.create({
        eventId,
        eventType: 'payment.completed',
        aggregateType: 'Payment',
        aggregateId: 'PL-F1-1',
        payload: { paymentRef: 'PL-F1-1' },
        occurredAt: now(),
        status: 'PENDING',
      });

      await expect(repository.findPending(100)).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ eventId, status: 'PENDING' })]),
      );

      await repository.markPublished(eventId, now());
      await expect(prisma.outboxEvent.findUnique({ where: { eventId } })).resolves.toMatchObject({
        eventId,
        status: 'PUBLISHED',
      });
    } finally {
      await prisma.outboxEvent.deleteMany({ where: { eventId } });
      await prisma.$disconnect();
    }
  });

  it('S4 persists a unique limit rule through PrismaLimitRuleRepository', async () => {
    const prisma = new S4Prisma(config);
    const repository = new PrismaLimitRuleRepository(prisma);
    const version = Number(String(Date.now()).slice(-9));

    try {
      const created = await repository.create({
        verificationTier: 'BASIC',
        version,
        minPaymentEgp: '1.00',
        maxPaymentEgp: '5000.00',
        singlePaymentCapEgp: '2000.00',
        dailyAllowanceEgp: '5000.00',
        effectiveFrom: now(),
        createdByStaffId: randomUUID(),
      });

      await expect(repository.findById(created.limitRuleId)).resolves.toMatchObject({
        limitRuleId: created.limitRuleId,
        version,
      });
    } finally {
      await prisma.limitRule.deleteMany({ where: { version } });
      await prisma.$disconnect();
    }
  });

  it('S5 persists a biller and finds it by id and code through PrismaBillerRepository', async () => {
    const prisma = new S5Prisma(config);
    const repository = new PrismaBillerRepository(prisma);
    const code = `F1${unique()}`.slice(0, 30);

    try {
      const created = await repository.create({
        code,
        name: 'F1 Biller',
        protocol: 'REST_JSON',
        adapterKey: 'f1-biller',
        timeoutMs: 5_000,
        settlementCycle: 'REAL_TIME',
      });

      await expect(repository.findById(created.billerId)).resolves.toMatchObject({
        billerId: created.billerId,
        code,
      });
      await expect(repository.findByCode(code)).resolves.toMatchObject({
        billerId: created.billerId,
      });
    } finally {
      await prisma.biller.deleteMany({ where: { code } });
      await prisma.$disconnect();
    }
  });

  it('S6 persists a deduplicated task through PrismaNotificationTaskRepository', async () => {
    const prisma = new S6Prisma(config);
    const repository = new PrismaNotificationTaskRepository(prisma);
    const dedupKey = `f1:${unique()}`;

    try {
      const created = await repository.create({
        eventKey: 'payment.completed',
        channel: 'SMS',
        dedupKey,
        status: 'PENDING',
        nextDueAt: now(),
      });

      await expect(repository.findById(created.notificationId)).resolves.toMatchObject({
        notificationId: created.notificationId,
        dedupKey,
      });
    } finally {
      await prisma.notificationTask.deleteMany({ where: { dedupKey } });
      await prisma.$disconnect();
    }
  });

  it('S7 persists a settlement record through PrismaSettlementRecordRepository', async () => {
    const prisma = new S7Prisma(config);
    const repository = new PrismaSettlementRecordRepository(prisma);
    const fileName = `f1-${unique()}.csv`;
    const billerId = randomUUID();
    const businessDate = new Date('2026-12-13');

    try {
      const created = await repository.create({
        billerId,
        fileName,
        businessDate,
        checksum: 'b'.repeat(64),
        totalEgp: '100.00',
        status: 'IMPORTED',
      });

      await expect(repository.findById(created.settlementRecordId)).resolves.toMatchObject({
        settlementRecordId: created.settlementRecordId,
        fileName,
      });
    } finally {
      await prisma.settlementRecord.deleteMany({ where: { billerId, fileName } });
      await prisma.$disconnect();
    }
  });
});
