import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService as S1Prisma } from '../../apps/s1-access-security/src/database/prisma.service';
import { PrismaAuthOtpChallengeRepository } from '../../apps/s1-access-security/src/auth-rbac/repositories/auth-otp-challenge.repository';
import { PrismaService as S2Prisma } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaCustomerRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/customer.repository';
import { PrismaService as S3Prisma } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { PrismaOutboxEventRepository } from '../../apps/s3-payment-orchestration/src/outbox/repositories/outbox-event.repository';
import { PrismaService as S4Prisma } from '../../apps/s4-fraud-risk/src/database/prisma.service';
import { PrismaLimitRuleRepository } from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/limit-rule.repository';
import { PrismaIdempotencyRecordRepository as S4IdempotencyRecordRepository } from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/idempotency-record.repository';
import { PrismaAuditRecordRepository as S4AuditRecordRepository } from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/audit-record.repository';
import { PrismaFraudUnitOfWork } from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/fraud-unit-of-work';
import { LimitConfigService } from '../../apps/s4-fraud-risk/src/fraud-checks/limit-config-service.service';
import type { ActorContext } from '../../apps/s4-fraud-risk/src/fraud-checks/ports/actor-context.port';
import type { CreateLimitRuleRequestDto } from '../../apps/s4-fraud-risk/src/fraud-checks/dto/limit-rules.dto';
import { PrismaService as S5Prisma } from '../../apps/s5-biller-integration/src/database/prisma.service';
import { PrismaBillerRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller.repository';
import { PrismaBillerCatalogWriter } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller-catalog-writer.repository';
import { PrismaService as S6Prisma } from '../../apps/s6-notification/src/database/prisma.service';
import { PrismaNotificationTaskRepository } from '../../apps/s6-notification/src/notifications/repositories/notification-task.repository';
import { PrismaService as S7Prisma } from '../../apps/s7-reconciliation/src/database/prisma.service';
import { PrismaSettlementRecordRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/settlement-record.repository';
import { PrismaAuditRecordRepository } from '../../apps/s2-account-ledger/src/audit-trail/repositories/audit-record.repository';
import { PrismaWalletRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/wallet.repository';
import { PrismaWalletBalanceProjectionRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/wallet-balance-projection.repository';
import { PrismaPaymentRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment.repository';
import { PrismaPaymentRetryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment-retry.repository';
import { PrismaPaymentStateHistoryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment-state-history.repository';
import { PrismaRefundRequestRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-request.repository';
import { PrismaRefundRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-record.repository';
import { PrismaIdempotencyRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/idempotency-record.repository';
import {
  FeeRuleVersionConflictError,
  PrismaFeeRuleRepository,
} from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/fee-rule.repository';
import { PrismaPromotionRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/promotion.repository';
import { PrismaBillerServiceRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller-service.repository';
import { PrismaServiceInputFieldRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/service-input-field.repository';
import { PrismaBillerEventRepository } from '../../apps/s5-biller-integration/src/biller-integration/repositories/biller-event.repository';
import { PrismaReconciliationRunRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-run.repository';
import { PrismaReconciliationDiscrepancyRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-discrepancy.repository';
import { PrismaPaymentAnalyticsRepository } from '../../apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository';
import {
  PAYMENT_ANALYTICS_AGGREGATE_TYPE,
  PAYMENT_ANALYTICS_EVENT_TYPE,
} from '../../apps/s7-reconciliation/src/admin-analytics/domain/payment-analytics-projection';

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
  it('S1 persists, consumes and reads an OTP challenge through PrismaAuthOtpChallengeRepository', async () => {
    const prisma = new S1Prisma(config);
    const repository = new PrismaAuthOtpChallengeRepository(prisma);
    const challengeId = randomUUID();
    const actorId = randomUUID();
    const createdAt = now();

    try {
      await repository.create({
        challengeId,
        actorId,
        purpose: 'LOGIN',
        action: null,
        sessionId: null,
        channel: 'SMS',
        otpHash: 'a'.repeat(64),
        expiresAt: new Date(createdAt.getTime() + 60_000),
        consumedAt: null,
        failedAttempts: 0,
        createdAt,
      });

      await expect(repository.findById(challengeId)).resolves.toMatchObject({
        challengeId,
        actorId,
        purpose: 'LOGIN',
      });

      await expect(repository.consume(challengeId, now())).resolves.toBe(true);
      await expect(repository.consume(challengeId, now())).resolves.toBe(false);
      await expect(repository.findById(challengeId)).resolves.toMatchObject({
        consumedAt: expect.any(Date),
      });
    } finally {
      await prisma.authOtpChallenge.deleteMany({ where: { challengeId } });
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

/**
 * Diagram-port round-trips. Each case exercises one adopted repository method
 * against the migrated schema; the static guard proves the names, this proves
 * the keys and the behavior.
 */
describeDb('repository diagram ports on Postgres', () => {
  it('S2-WALLET-01 - findByPhone resolves the unique customer and save upserts it', async () => {
    const prisma = new S2Prisma(config);
    const repository = new PrismaCustomerRepository(prisma);
    const phone = `+2012${Date.now().toString().slice(-8)}`;

    try {
      const created = await repository.create({
        phone,
        fullName: 'Phone Customer',
        nationalIdHash: 'c'.repeat(64),
        verificationTier: 'BASIC',
        accountStatus: 'ACTIVE',
      });

      await expect(repository.findByPhone(phone)).resolves.toMatchObject({
        customerId: created.customerId,
      });
      await expect(
        repository.save({ ...created, fullName: 'Renamed Customer' }),
      ).resolves.toMatchObject({ customerId: created.customerId, fullName: 'Renamed Customer' });
    } finally {
      await prisma.customer.deleteMany({ where: { phone } });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-03 - findByOwner and findByWallet read the single projection', async () => {
    const prisma = new S2Prisma(config);
    const wallets = new PrismaWalletRepository(prisma);
    const projections = new PrismaWalletBalanceProjectionRepository(prisma);
    const phone = `+2013${Date.now().toString().slice(-8)}`;
    let walletId: string | undefined;

    try {
      const customer = await prisma.customer.create({
        data: {
          phone,
          fullName: 'Wallet Customer',
          nationalIdHash: 'd'.repeat(64),
          verificationTier: 'BASIC',
          accountStatus: 'ACTIVE',
        },
      });
      const wallet = await wallets.create({
        customer: { connect: { customerId: customer.customerId } },
        walletType: 'CUSTOMER_WALLET',
        currency: 'EGP',
        accountStatus: 'ACTIVE',
      });
      walletId = wallet.walletId;
      await projections.create({
        walletId,
        availableEgp: '10.00',
        heldEgp: '0.00',
        sourcePosition: 0n,
        rebuiltAt: now(),
      });

      await expect(wallets.findByOwner(customer.customerId)).resolves.toEqual([
        expect.objectContaining({ walletId }),
      ]);
      const projection = await projections.findByWallet(walletId);
      expect(projection?.availableEgp.toFixed(2)).toBe('10.00');
    } finally {
      if (walletId) {
        await prisma.walletBalanceProjection.deleteMany({ where: { walletId } });
        await prisma.wallet.deleteMany({ where: { walletId } });
      }
      await prisma.customer.deleteMany({ where: { phone } });
      await prisma.$disconnect();
    }
  });

  it('S2-AUDIT-01 - search applies actor/action/entity filters', async () => {
    const prisma = new S2Prisma(config);
    const repository = new PrismaAuditRecordRepository(prisma);
    const actorId = randomUUID();

    try {
      await repository.append({
        auditId: randomUUID(),
        actorType: 'STAFF',
        actorId,
        actorLabel: 'auditor',
        action: 'ACCOUNT_BLOCK',
        entityType: 'Customer',
        entityId: 'c-1',
        occurredAt: now(),
        retentionUntil: new Date('2033-01-01'),
      });
      await repository.append({
        auditId: randomUUID(),
        actorType: 'STAFF',
        actorId,
        actorLabel: 'auditor',
        action: 'ACCOUNT_UNBLOCK',
        entityType: 'Customer',
        entityId: 'c-1',
        occurredAt: now(),
        retentionUntil: new Date('2033-01-01'),
      });

      const rows = await repository.search({ actorId, action: 'ACCOUNT_BLOCK' });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ action: 'ACCOUNT_BLOCK', entityType: 'Customer' });
    } finally {
      await prisma.auditRecord.deleteMany({ where: { actorId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-02 - search filters by biller and keyset position', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaPaymentRepository(prisma);
    const billerId = randomUUID();
    const customerId = randomUUID();
    const base = {
      customerId,
      walletId: randomUUID(),
      billerId,
      serviceId: randomUUID(),
      amountEgp: '10.00',
      feeEgp: '1.00',
      totalEgp: '11.00',
      currency: 'EGP',
      actorType: 'CUSTOMER' as const,
      actorId: customerId,
    };

    try {
      const first = await repository.create({
        ...base,
        paymentRef: `PL-${unique()}`,
        state: 'INITIATED',
        createdAt: new Date(Date.now() - 1_000),
      });
      const second = await repository.create({
        ...base,
        paymentRef: `PL-${unique()}`,
        state: 'COMPLETED',
        createdAt: now(),
      });

      const page = await repository.search({ billerId, limit: 1 });
      expect(page).toHaveLength(1);
      expect(page[0].paymentRef).toBe(second.paymentRef);

      const next = await repository.search({
        billerId,
        after: { createdAt: page[0].createdAt, paymentRef: page[0].paymentRef },
        limit: 1,
      });
      expect(next).toHaveLength(1);
      expect(next[0].paymentRef).toBe(first.paymentRef);
      await expect(repository.findByRef(first.paymentRef)).resolves.toMatchObject({
        state: 'INITIATED',
      });
    } finally {
      await prisma.payment.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-02 - equal createdAt rows page by paymentRef without repeats', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaPaymentRepository(prisma);
    const billerId = randomUUID();
    const customerId = randomUUID();
    const createdAt = new Date('2026-12-04T08:00:00.000Z');
    const base = {
      customerId,
      walletId: randomUUID(),
      billerId,
      serviceId: randomUUID(),
      amountEgp: '10.00',
      feeEgp: '1.00',
      totalEgp: '11.00',
      currency: 'EGP',
      actorType: 'CUSTOMER' as const,
      actorId: customerId,
      state: 'INITIATED' as const,
      createdAt,
    };
    const refs = [`PL-${unique()}-A`, `PL-${unique()}-B`, `PL-${unique()}-C`].sort().reverse();

    try {
      for (const paymentRef of refs) {
        await repository.create({ ...base, paymentRef });
      }

      const first = await repository.search({ billerId, limit: 2 });
      expect(first.map((row) => row.paymentRef)).toEqual(refs.slice(0, 2));

      const second = await repository.search({
        billerId,
        after: {
          createdAt: first[1].createdAt,
          paymentRef: first[1].paymentRef,
        },
        limit: 2,
      });
      expect(second.map((row) => row.paymentRef)).toEqual(refs.slice(2));

      const all = [...first, ...second].map((row) => row.paymentRef);
      expect(new Set(all).size).toBe(3);
    } finally {
      await prisma.payment.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-02 - a date range is from-inclusive and to-exclusive', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaPaymentRepository(prisma);
    const billerId = randomUUID();
    const customerId = randomUUID();
    const base = {
      customerId,
      walletId: randomUUID(),
      billerId,
      serviceId: randomUUID(),
      amountEgp: '10.00',
      feeEgp: '1.00',
      totalEgp: '11.00',
      currency: 'EGP',
      actorType: 'CUSTOMER' as const,
      actorId: customerId,
      state: 'INITIATED' as const,
    };
    const t0 = new Date('2026-12-01T00:00:00.000Z');
    const t1 = new Date('2026-12-02T00:00:00.000Z');
    const t2 = new Date('2026-12-03T00:00:00.000Z');
    const inside = `PL-${unique()}`;

    try {
      await repository.create({ ...base, paymentRef: `PL-${unique()}`, createdAt: t0 });
      await repository.create({ ...base, paymentRef: inside, createdAt: t1 });
      await repository.create({ ...base, paymentRef: `PL-${unique()}`, createdAt: t2 });

      const rows = await repository.search({ billerId, from: t1, to: t2 });
      expect(rows.map((row) => row.paymentRef)).toEqual([inside]);
    } finally {
      await prisma.payment.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-02 - an owner scope is ANDed with a conflicting customerId filter', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaPaymentRepository(prisma);
    const billerId = randomUUID();
    const owner = randomUUID();
    const other = randomUUID();
    const base = {
      walletId: randomUUID(),
      billerId,
      serviceId: randomUUID(),
      amountEgp: '10.00',
      feeEgp: '1.00',
      totalEgp: '11.00',
      currency: 'EGP',
      actorType: 'CUSTOMER' as const,
      state: 'INITIATED' as const,
    };
    const ownRef = `PL-${unique()}`;
    const otherRef = `PL-${unique()}`;

    try {
      await repository.create({
        ...base,
        paymentRef: ownRef,
        customerId: owner,
        actorId: owner,
      });
      await repository.create({
        ...base,
        paymentRef: otherRef,
        customerId: other,
        actorId: other,
      });

      const scoped = await repository.search({
        billerId,
        ownerActor: { actorType: 'CUSTOMER', actorId: owner },
      });
      expect(scoped.map((row) => row.paymentRef)).toEqual([ownRef]);

      const conflicting = await repository.search({
        billerId,
        customerId: other,
        ownerActor: { actorType: 'CUSTOMER', actorId: owner },
      });
      expect(conflicting).toEqual([]);
    } finally {
      await prisma.payment.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-04 - refund requests and posted hold releases round-trip by paymentRef', async () => {
    const prisma = new S3Prisma(config);
    const payments = new PrismaPaymentRepository(prisma);
    const requests = new PrismaRefundRequestRepository(prisma);
    const records = new PrismaRefundRecordRepository(prisma);
    const customerId = randomUUID();
    const paymentRef = `PL-${unique()}`;

    try {
      await payments.create({
        paymentRef,
        customerId,
        walletId: randomUUID(),
        billerId: randomUUID(),
        serviceId: randomUUID(),
        amountEgp: '10.00',
        feeEgp: '1.00',
        totalEgp: '11.00',
        currency: 'EGP',
        state: 'COMPLETED',
        actorType: 'CUSTOMER',
        actorId: customerId,
      });
      const request = await prisma.refundRequest.create({
        data: {
          paymentRef,
          requestedByCustomerId: customerId,
          priorState: 'COMPLETED',
          refundDeadline: new Date('2027-01-16T00:00:00Z'),
          reason: 'duplicate',
          status: 'REQUESTED',
          requestedAt: new Date('2026-12-16T00:00:00Z'),
        },
      });
      await prisma.refundRecord.create({
        data: {
          paymentRef,
          refundType: 'HOLD_RELEASE',
          principalEgp: '10.00',
          feeEgp: '1.00',
          commissionEgp: '0.00',
          status: 'POSTED',
          reason: 'hold released',
        },
      });

      await expect(requests.findByPayment(paymentRef)).resolves.toEqual([
        expect.objectContaining({ refundRequestId: request.refundRequestId, status: 'REQUESTED' }),
      ]);
      await expect(records.findByPayment(paymentRef)).resolves.toEqual([
        expect.objectContaining({ refundType: 'HOLD_RELEASE', status: 'POSTED' }),
      ]);
    } finally {
      await prisma.refundRecord.deleteMany({ where: { paymentRef } });
      await prisma.refundRequest.deleteMany({ where: { paymentRef } });
      await prisma.payment.deleteMany({ where: { paymentRef } });
      await prisma.$disconnect();
    }
  });

  it('S3-REF-01 - the open-request partial unique index and the decision CAS hold', async () => {
    const prisma = new S3Prisma(config);
    const payments = new PrismaPaymentRepository(prisma);
    const requests = new PrismaRefundRequestRepository(prisma);
    const customerId = randomUUID();
    const paymentRef = `PL-${unique()}`;
    const now = new Date('2026-12-17T12:00:00Z');
    const requestData = {
      paymentRef,
      requestedByCustomerId: customerId,
      priorState: 'COMPLETED',
      refundDeadline: new Date('2027-01-16T00:00:00Z'),
      reason: 'duplicate',
      status: 'REQUESTED' as const,
      requestedAt: now,
    };

    try {
      await payments.create({
        paymentRef,
        customerId,
        walletId: randomUUID(),
        billerId: randomUUID(),
        serviceId: randomUUID(),
        amountEgp: '10.00',
        feeEgp: '1.00',
        totalEgp: '11.00',
        currency: 'EGP',
        state: 'COMPLETED',
        actorType: 'CUSTOMER',
        actorId: customerId,
      });
      const first = await requests.create(requestData);

      const index = await prisma.$queryRaw<Array<{ indexname: string }>>`
        SELECT indexname FROM pg_indexes
        WHERE schemaname = 's3_payment'
          AND tablename = 'refund_request'
          AND indexname = 'refund_request_payment_ref_requested_key'
      `;
      expect(index).toHaveLength(1);
      await expect(requests.create(requestData)).rejects.toMatchObject({ code: 'P2002' });

      await expect(
        requests.markApproval(first.refundRequestId, randomUUID(), randomUUID()),
      ).resolves.toBe(true);
      await expect(
        requests.markApproval(first.refundRequestId, randomUUID(), randomUUID()),
      ).resolves.toBe(false);
      await expect(requests.approve(first.refundRequestId, randomUUID(), now)).resolves.toBeNull();
      const approvalId = (await requests.findById(first.refundRequestId))!.approvalId!;
      await expect(requests.approve(first.refundRequestId, approvalId, now)).resolves.toMatchObject(
        { status: 'APPROVED' },
      );
      await expect(requests.approve(first.refundRequestId, approvalId, now)).resolves.toBeNull();

      const second = await requests.create(requestData);
      const decisionId = randomUUID();
      await expect(requests.reject(second.refundRequestId, decisionId, now)).resolves.toMatchObject(
        { status: 'REJECTED', decisionId },
      );
      await expect(requests.reject(second.refundRequestId, randomUUID(), now)).resolves.toBeNull();
    } finally {
      await prisma.refundRequest.deleteMany({ where: { paymentRef } });
      await prisma.payment.deleteMany({ where: { paymentRef } });
      await prisma.$disconnect();
    }
  });

  it('S3-REF-02 - T17 and T18 are compare-and-set on the payment version', async () => {
    const prisma = new S3Prisma(config);
    const payments = new PrismaPaymentRepository(prisma);
    const customerId = randomUUID();
    const t17Ref = `PL-${unique()}`;
    const t18Ref = `PL-${unique()}`;
    const base = {
      customerId,
      walletId: randomUUID(),
      billerId: randomUUID(),
      serviceId: randomUUID(),
      amountEgp: '10.00',
      feeEgp: '1.00',
      totalEgp: '11.00',
      currency: 'EGP',
      state: 'REFUNDREQUESTED' as const,
      actorType: 'CUSTOMER' as const,
      actorId: customerId,
    };

    try {
      await payments.create({ paymentRef: t17Ref, ...base });
      const approved = await payments.transition(t17Ref, 'REFUNDREQUESTED', 0, {
        state: 'REFUNDED',
      });
      expect(approved).toMatchObject({ state: 'REFUNDED', stateVersion: 1 });
      await expect(
        payments.transition(t17Ref, 'REFUNDREQUESTED', 0, { state: 'COMPLETED' }),
      ).resolves.toBeNull();

      await payments.create({ paymentRef: t18Ref, ...base });
      const restored = await payments.transition(t18Ref, 'REFUNDREQUESTED', 0, {
        state: 'COMPLETED',
      });
      expect(restored).toMatchObject({ state: 'COMPLETED', stateVersion: 1 });
      await expect(
        payments.transition(t18Ref, 'REFUNDREQUESTED', 0, { state: 'REFUNDED' }),
      ).resolves.toBeNull();
    } finally {
      await prisma.payment.deleteMany({ where: { paymentRef: { in: [t17Ref, t18Ref] } } });
      await prisma.$disconnect();
    }
  });

  it('S3-UNKNOWN-01 - findDue returns only due retries and findDueForRetry joins the payment', async () => {
    const prisma = new S3Prisma(config);
    const payments = new PrismaPaymentRepository(prisma);
    const retries = new PrismaPaymentRetryRepository(prisma);
    const customerId = randomUUID();
    const paymentRef = `PL-${unique()}`;

    try {
      await payments.create({
        paymentRef,
        customerId,
        walletId: randomUUID(),
        billerId: randomUUID(),
        serviceId: randomUUID(),
        amountEgp: '5.00',
        feeEgp: '0.50',
        totalEgp: '5.50',
        currency: 'EGP',
        state: 'UNKNOWN',
        actorType: 'CUSTOMER',
        actorId: customerId,
      });
      const due = await retries.create({
        paymentRef,
        retryKind: 'TIMEOUT_REQUERY',
        attemptNo: 1,
        maxAttempts: 3,
        nextDueAt: new Date(Date.now() - 1_000),
        status: 'PENDING',
      });
      await retries.create({
        paymentRef,
        retryKind: 'TIMEOUT_REQUERY',
        attemptNo: 2,
        maxAttempts: 3,
        nextDueAt: new Date(Date.now() + 60_000),
        status: 'PENDING',
      });

      const pending = (await retries.findDue(now())).filter((row) => row.paymentRef === paymentRef);
      expect(pending.map((row) => row.retryId)).toEqual([due.retryId]);
      await expect(retries.findByPayment(paymentRef)).resolves.toHaveLength(2);
      await expect(payments.findDueForRetry(now())).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ paymentRef })]),
      );
    } finally {
      await prisma.paymentRetry.deleteMany({ where: { paymentRef } });
      await prisma.payment.deleteMany({ where: { paymentRef } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-05 - history is append-only by ref', async () => {
    const prisma = new S3Prisma(config);
    const payments = new PrismaPaymentRepository(prisma);
    const history = new PrismaPaymentStateHistoryRepository(prisma);
    const customerId = randomUUID();
    const paymentRef = `PL-${unique()}`;
    const actorId = randomUUID();

    try {
      await payments.create({
        paymentRef,
        customerId,
        walletId: randomUUID(),
        billerId: randomUUID(),
        serviceId: randomUUID(),
        amountEgp: '7.00',
        feeEgp: '0.70',
        totalEgp: '7.70',
        currency: 'EGP',
        state: 'INITIATED',
        actorType: 'CUSTOMER',
        actorId: customerId,
      });
      await history.append({
        historyId: randomUUID(),
        paymentRef,
        toState: 'FUNDSHELD',
        transitionEvent: 'hold',
        expectedStateVersion: 0,
        actorType: 'CUSTOMER',
        actorId,
        occurredAt: new Date(Date.now() - 1_000),
      });
      await history.append({
        historyId: randomUUID(),
        paymentRef,
        fromState: 'FUNDSHELD',
        toState: 'SENTTOBILLER',
        transitionEvent: 'send',
        expectedStateVersion: 1,
        actorType: 'SYSTEM',
        actorId,
        occurredAt: now(),
      });

      const tieAt = new Date(now().getTime() + 1_000);
      const tieA = randomUUID();
      const tieB = randomUUID();
      await history.append({
        historyId: tieB,
        paymentRef,
        fromState: 'SENTTOBILLER',
        toState: 'COMPLETED',
        transitionEvent: 'SUCCESS_CONFIRMED',
        expectedStateVersion: 2,
        actorType: 'SYSTEM',
        actorId,
        occurredAt: tieAt,
      });
      await history.append({
        historyId: tieA,
        paymentRef,
        fromState: 'SENTTOBILLER',
        toState: 'UNKNOWN',
        transitionEvent: 'TIMEOUT',
        expectedStateVersion: 2,
        actorType: 'SYSTEM',
        actorId,
        occurredAt: tieAt,
      });

      const rows = await history.findByPayment(paymentRef);
      expect(rows.map((row) => row.toState)).toEqual([
        'FUNDSHELD',
        'SENTTOBILLER',
        ...([tieA, tieB].sort()[0] === tieA ? ['UNKNOWN', 'COMPLETED'] : ['COMPLETED', 'UNKNOWN']),
      ]);
      expect(rows[0].fromState).toBeNull();
      expect(rows.slice(2).map((row) => row.historyId)).toEqual([tieA, tieB].sort());
    } finally {
      await prisma.paymentStateHistory.deleteMany({ where: { paymentRef } });
      await prisma.payment.deleteMany({ where: { paymentRef } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-03 - idempotency claim is unique and a hash mismatch conflicts', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaIdempotencyRecordRepository(prisma);
    const actorId = randomUUID();
    const idempotencyKey = `idem-${unique()}`;
    const input = {
      actorType: 'CUSTOMER' as const,
      actorId,
      endpoint: 'POST /payments',
      idempotencyKey,
      payloadHash: 'a'.repeat(64),
      status: 'IN_FLIGHT' as const,
      startedAt: now(),
      retentionUntil: new Date('2027-01-01'),
    };

    try {
      await expect(repository.claim(input)).resolves.toMatchObject({
        claimed: true,
        payloadHashMatches: true,
      });
      const second = await repository.claim(input);
      expect(second).toMatchObject({ claimed: false, payloadHashMatches: true });

      await expect(
        repository.claim({ ...input, payloadHash: 'b'.repeat(64) }),
      ).resolves.toMatchObject({ claimed: false, payloadHashMatches: false });

      await expect(
        repository.find('CUSTOMER', actorId, 'POST /payments', idempotencyKey),
      ).resolves.toMatchObject({ idempotencyKey });

      await repository.complete(second.record, { status: 201, body: { paymentRef: 'PL-1' } });
      await expect(
        repository.find('CUSTOMER', actorId, 'POST /payments', idempotencyKey),
      ).resolves.toMatchObject({ status: 'COMPLETED', responseStatus: 201 });
    } finally {
      await prisma.idempotencyRecord.deleteMany({ where: { actorId } });
      await prisma.$disconnect();
    }
  });

  it('S3-FEE-01 - findEffective resolves the version valid at a date', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaFeeRuleRepository(prisma);
    const billerId = randomUUID();
    const createdByStaffId = randomUUID();

    try {
      const v1 = await repository.create({
        billerId,
        version: 1,
        formulaType: 'FLAT',
        flatAmountEgp: '1.00',
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        createdByStaffId,
      });
      const v2 = await repository.create({
        billerId,
        version: 2,
        formulaType: 'FLAT',
        flatAmountEgp: '2.00',
        effectiveFrom: new Date('2026-06-01T00:00:00.000Z'),
        createdByStaffId,
      });

      await expect(
        repository.findEffective(billerId, new Date('2026-03-01T00:00:00.000Z')),
      ).resolves.toMatchObject({ feeRuleId: v1.feeRuleId });
      await expect(
        repository.findEffective(billerId, new Date('2026-07-01T00:00:00.000Z')),
      ).resolves.toMatchObject({ feeRuleId: v2.feeRuleId });
      await expect(repository.findByBiller(billerId)).resolves.toHaveLength(2);
    } finally {
      await prisma.feeRule.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S3-FEE-03 - findActive excludes ended and disabled promotions', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaPromotionRepository(prisma);
    const billerId = randomUUID();
    const createdByStaffId = randomUUID();
    const at = new Date('2026-12-13T12:00:00.000Z');

    try {
      const active = await repository.create({
        billerId,
        name: 'Active',
        startsAt: new Date('2026-12-01T00:00:00.000Z'),
        endsAt: new Date('2026-12-31T00:00:00.000Z'),
        status: 'ACTIVE',
        createdByStaffId,
      });
      await repository.create({
        billerId,
        name: 'Ended',
        startsAt: new Date('2026-11-01T00:00:00.000Z'),
        endsAt: new Date('2026-11-30T00:00:00.000Z'),
        status: 'ACTIVE',
        createdByStaffId,
      });
      await repository.create({
        billerId,
        name: 'Disabled',
        startsAt: new Date('2026-12-01T00:00:00.000Z'),
        endsAt: new Date('2026-12-31T00:00:00.000Z'),
        status: 'DISABLED',
        createdByStaffId,
      });

      await expect(repository.findActive(billerId, at)).resolves.toMatchObject({
        promotionId: active.promotionId,
      });
    } finally {
      await prisma.promotion.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S3-FEE-01 - findPage orders ties by version and feeRuleId', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaFeeRuleRepository(prisma);
    const billerId = randomUUID();
    const otherBiller = randomUUID();
    const createdByStaffId = randomUUID();
    const effectiveFrom = new Date('2026-01-01T00:00:00.000Z');

    try {
      const v1 = await repository.create({
        billerId,
        version: 1,
        formulaType: 'FLAT',
        flatAmountEgp: '1.00',
        effectiveFrom,
        createdByStaffId,
      });
      const v2 = await repository.create({
        billerId,
        version: 2,
        formulaType: 'FLAT',
        flatAmountEgp: '2.00',
        effectiveFrom,
        createdByStaffId,
      });
      await repository.create({
        billerId: otherBiller,
        version: 9,
        formulaType: 'FLAT',
        flatAmountEgp: '9.00',
        effectiveFrom,
        createdByStaffId,
      });

      const page = await repository.findPage({ billerId, take: 10 });

      expect(page.map((rule) => rule.feeRuleId)).toEqual([
        ...[v1, v2]
          .sort((a, b) => b.version - a.version || b.feeRuleId.localeCompare(a.feeRuleId))
          .map((rule) => rule.feeRuleId),
      ]);
      await expect(repository.findMaxVersion(billerId)).resolves.toBe(2);
    } finally {
      await prisma.feeRule.deleteMany({ where: { billerId: { in: [billerId, otherBiller] } } });
      await prisma.$disconnect();
    }
  });

  it('S3-FEE-02 - concurrent creates serialize to distinct versions', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaFeeRuleRepository(prisma);
    const billerId = randomUUID();
    const createdByStaffId = randomUUID();
    const rule = {
      billerId,
      version: 1,
      formulaType: 'FLAT' as const,
      flatAmountEgp: '1.00',
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      createdByStaffId,
    };

    try {
      const results = await Promise.allSettled([repository.create(rule), repository.create(rule)]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');
      expect(rejected && rejected.reason).toBeInstanceOf(FeeRuleVersionConflictError);

      await expect(repository.findMaxVersion(billerId)).resolves.toBe(1);
      await expect(repository.create({ ...rule, version: 2 })).resolves.toMatchObject({
        version: 2,
      });
    } finally {
      await prisma.feeRule.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S3-FEE-02 - the higher overlapping version is findEffective inside the overlap', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaFeeRuleRepository(prisma);
    const billerId = randomUUID();
    const createdByStaffId = randomUUID();

    try {
      const open = await repository.create({
        billerId,
        version: 1,
        formulaType: 'FLAT',
        flatAmountEgp: '1.00',
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        effectiveTo: null,
        createdByStaffId,
      });
      const narrow = await repository.create({
        billerId,
        version: 2,
        formulaType: 'FLAT',
        flatAmountEgp: '2.00',
        effectiveFrom: new Date('2026-02-01T00:00:00.000Z'),
        effectiveTo: new Date('2026-03-01T00:00:00.000Z'),
        createdByStaffId,
      });

      await expect(
        repository.findEffective(billerId, new Date('2026-02-15T00:00:00.000Z')),
      ).resolves.toMatchObject({ feeRuleId: narrow.feeRuleId });
      await expect(
        repository.findEffective(billerId, new Date('2026-04-01T00:00:00.000Z')),
      ).resolves.toMatchObject({ feeRuleId: open.feeRuleId });
    } finally {
      await prisma.feeRule.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S3-FEE-04 - a promotion update round-trips its window and status', async () => {
    const prisma = new S3Prisma(config);
    const repository = new PrismaPromotionRepository(prisma);
    const billerId = randomUUID();
    const createdByStaffId = randomUUID();

    try {
      const created = await repository.create({
        billerId,
        name: 'Round trip',
        startsAt: new Date('2026-12-01T00:00:00.000Z'),
        endsAt: new Date('2026-12-31T00:00:00.000Z'),
        feeOverrideEgp: '10.00',
        status: 'ACTIVE',
        createdByStaffId,
      });

      const updated = await repository.update(created.promotionId, {
        status: 'DISABLED',
        startsAt: new Date('2026-12-02T00:00:00.000Z'),
        feeOverrideEgp: null,
      });

      expect(updated).toMatchObject({ status: 'DISABLED', feeOverrideEgp: null });
      expect(updated.startsAt.toISOString()).toBe('2026-12-02T00:00:00.000Z');
      await expect(repository.findById(created.promotionId)).resolves.toMatchObject({
        status: 'DISABLED',
      });
    } finally {
      await prisma.promotion.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S4-FRAUD-01 - findEffective returns the tier rule valid at a date', async () => {
    const prisma = new S4Prisma(config);
    const repository = new PrismaLimitRuleRepository(prisma);
    const createdByStaffId = randomUUID();
    const version = Number(String(Date.now()).slice(-9));
    const versions = [version, version + 1];

    try {
      const v1 = await repository.create({
        verificationTier: 'VERIFIED',
        version: versions[0],
        minPaymentEgp: '1.00',
        maxPaymentEgp: '5000.00',
        singlePaymentCapEgp: '2000.00',
        dailyAllowanceEgp: '5000.00',
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        createdByStaffId,
      });
      const v2 = await repository.create({
        verificationTier: 'VERIFIED',
        version: versions[1],
        minPaymentEgp: '1.00',
        maxPaymentEgp: '9000.00',
        singlePaymentCapEgp: '4000.00',
        dailyAllowanceEgp: '9000.00',
        effectiveFrom: new Date('2026-06-01T00:00:00.000Z'),
        createdByStaffId,
      });

      await expect(
        repository.findEffective('VERIFIED', new Date('2026-03-01T00:00:00.000Z')),
      ).resolves.toMatchObject({ limitRuleId: v1.limitRuleId });
      await expect(
        repository.findEffective('VERIFIED', new Date('2026-07-01T00:00:00.000Z')),
      ).resolves.toMatchObject({ limitRuleId: v2.limitRuleId });
      await expect(repository.findByTier('VERIFIED')).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ limitRuleId: v1.limitRuleId }),
          expect.objectContaining({ limitRuleId: v2.limitRuleId }),
        ]),
      );
    } finally {
      await prisma.limitRule.deleteMany({ where: { version: { in: versions } } });
      await prisma.$disconnect();
    }
  });

  it('S4-FRAUD-02 - persists a versioned rule and findEffective sees it', async () => {
    const prisma = new S4Prisma(config);
    const repository = new PrismaLimitRuleRepository(prisma);
    const createdByStaffId = randomUUID();
    const version = 100_000 + Number(String(Date.now()).slice(-6));

    try {
      await repository.create({
        verificationTier: 'BASIC',
        version,
        minPaymentEgp: '5.00',
        maxPaymentEgp: '8000.00',
        singlePaymentCapEgp: '3000.00',
        dailyAllowanceEgp: '5000.00',
        effectiveFrom: new Date('2040-01-01T00:00:00.000Z'),
        createdByStaffId,
      });

      await expect(repository.findMaxVersion('BASIC')).resolves.toBeGreaterThanOrEqual(version);
      await expect(
        repository.findEffective('BASIC', new Date('2040-01-02T00:00:00.000Z')),
      ).resolves.toMatchObject({ version, createdByStaffId });
    } finally {
      await prisma.limitRule.deleteMany({ where: { version } });
      await prisma.$disconnect();
    }
  });

  it('S4-FRAUD-01 - lists effective rules by tier and effectiveAt with a stable cursor', async () => {
    const prisma = new S4Prisma(config);
    const repository = new PrismaLimitRuleRepository(prisma);
    const createdByStaffId = randomUUID();
    const base = 200_000 + Number(String(Date.now()).slice(-6));
    const versions = [base, base + 1, base + 2];

    try {
      for (const [index, version] of versions.entries()) {
        await repository.create({
          verificationTier: 'VERIFIED',
          version,
          minPaymentEgp: '5.00',
          maxPaymentEgp: '9000.00',
          singlePaymentCapEgp: '4000.00',
          dailyAllowanceEgp: '30000.00',
          effectiveFrom: new Date(`2040-0${index + 1}-01T00:00:00.000Z`),
          createdByStaffId,
        });
      }

      const first = await repository.findPage({
        verificationTier: 'VERIFIED',
        effectiveAt: new Date('2040-02-15T00:00:00.000Z'),
        take: 2,
      });
      expect(first.map((rule) => rule.version)).toEqual([base + 1, base]);

      const second = await repository.findPage({
        verificationTier: 'VERIFIED',
        effectiveAt: new Date('2040-02-15T00:00:00.000Z'),
        after: {
          effectiveFrom: first[1].effectiveFrom,
          version: first[1].version,
          limitRuleId: first[1].limitRuleId,
        },
        take: 2,
      });
      expect(second.map((rule) => rule.version)).toEqual([]);
    } finally {
      await prisma.limitRule.deleteMany({ where: { version: { in: versions } } });
      await prisma.$disconnect();
    }
  });

  it('S4-FRAUD-02 - claims once and completes in the owning schema', async () => {
    const prisma = new S4Prisma(config);
    const repository = new S4IdempotencyRecordRepository(prisma);
    const actorId = randomUUID();
    // The documented maximum is 128 characters; the column must store it.
    const idempotencyKey = `it-${unique()}`.padEnd(128, 'k');
    const input = {
      actorType: 'STAFF' as const,
      actorId,
      endpoint: 'POST /admin/limit-rules',
      idempotencyKey,
      payloadHash: 'a'.repeat(64),
      startedAt: new Date(),
      retentionUntil: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    };

    try {
      expect(idempotencyKey).toHaveLength(128);
      const first = await repository.claim(input);
      expect(first.claimed).toBe(true);
      expect(first.record.idempotencyKey).toHaveLength(128);

      const duplicate = await repository.claim({ ...input, payloadHash: 'b'.repeat(64) });
      expect(duplicate.claimed).toBe(false);
      expect(duplicate.payloadHashMatches).toBe(false);

      await repository.complete({
        ...first.record,
        status: 'COMPLETED',
        responseStatus: 201,
        responseSnapshot: { limitRuleId: randomUUID() },
        completedAt: new Date(),
      });

      await expect(
        repository.find('STAFF', actorId, input.endpoint, idempotencyKey),
      ).resolves.toMatchObject({ status: 'COMPLETED', responseStatus: 201 });
    } finally {
      await prisma.idempotencyRecord.deleteMany({ where: { actorId } });
      await prisma.$disconnect();
    }
  });

  it('S4-FRAUD-02 - concurrent creates serialize to distinct versions on Postgres', async () => {
    const prisma = new S4Prisma(config);
    const limits = new LimitConfigService(
      new PrismaLimitRuleRepository(prisma),
      new S4AuditRecordRepository(prisma),
      new S4IdempotencyRecordRepository(prisma),
      new PrismaFraudUnitOfWork(prisma),
    );
    const actor: ActorContext = {
      actorId: randomUUID(),
      actorType: 'STAFF',
      sessionId: randomUUID(),
      roles: ['ADMIN'],
    };
    const request: CreateLimitRuleRequestDto = {
      verificationTier: 'BASIC',
      minPaymentEgp: '5.00',
      maxPaymentEgp: '1000.00',
      singlePaymentCapEgp: '500.00',
      dailyAllowanceEgp: '5000.00',
      effectiveFrom: '2042-01-01T00:00:00.000Z',
      effectiveTo: null,
    };

    try {
      // Both transactions read the same max version; the unique
      // (verificationTier, version) constraint makes one retry and recompute.
      const created = await Promise.all([
        limits.createVersion(request, actor),
        limits.createVersion(request, actor),
      ]);
      expect(new Set(created.map((rule) => rule.version)).size).toBe(2);
      await expect(
        prisma.limitRule.count({ where: { createdByStaffId: actor.actorId } }),
      ).resolves.toBe(2);
    } finally {
      await prisma.auditRecord.deleteMany({ where: { actorId: actor.actorId } });
      await prisma.limitRule.deleteMany({ where: { createdByStaffId: actor.actorId } });
      await prisma.$disconnect();
    }
  });

  it('S5-CATALOG-01 - listCatalog returns enabled billers with nested services/fields and pagination', async () => {
    const prisma = new S5Prisma(config);
    const billers = new PrismaBillerRepository(prisma);
    const services = new PrismaBillerServiceRepository(prisma);
    const fields = new PrismaServiceInputFieldRepository(prisma);
    const suffix = unique().slice(-10);
    const codes = [`A${suffix}`, `B${suffix}`, `C${suffix}`];

    try {
      for (const [index, code] of codes.entries()) {
        const biller = await billers.create({
          code,
          name: `Catalog ${index}`,
          protocol: 'REST_JSON',
          adapterKey: 'catalog',
          timeoutMs: 5_000,
          settlementCycle: 'REAL_TIME',
          enabled: index !== 2,
        });
        const service = await services.create({
          biller: { connect: { billerId: biller.billerId } },
          code: `SVC${index}`,
          name: `Service ${index}`,
          enabled: true,
        });
        await fields.create({
          service: { connect: { serviceId: service.serviceId } },
          fieldName: 'second',
          dataType: 'NUMBER',
          required: false,
          displayOrder: 2,
        });
        await fields.create({
          service: { connect: { serviceId: service.serviceId } },
          fieldName: 'first',
          dataType: 'STRING',
          required: true,
          displayOrder: 1,
        });
      }

      // Ordering is by billerId, a random UUID, so expectations come from the ids, not creation order.
      const createdRows = await billers.findMany({
        where: { code: { in: codes } },
        orderBy: { billerId: 'asc' },
      });
      const ours = createdRows.map((row) => row.billerId);
      const enabledOurs = createdRows.filter((row) => row.enabled).map((row) => row.billerId);
      expect(ours).toHaveLength(3);
      expect(enabledOurs).toHaveLength(2);

      const catalog = await billers.listCatalog({ includeDisabled: true, limit: 1_000 });
      const catalogOurs = catalog.filter((row) => codes.includes(row.code));
      expect(catalogOurs.map((row) => row.billerId)).toEqual(ours);
      for (const row of catalogOurs) {
        expect(row.services[0].inputFields.map((field) => field.fieldName)).toEqual([
          'first',
          'second',
        ]);
      }

      const enabledCatalog = await billers.listCatalog({ includeDisabled: false, limit: 1_000 });
      expect(
        enabledCatalog.filter((row) => codes.includes(row.code)).map((row) => row.billerId),
      ).toEqual(enabledOurs);

      // The repository returns take: limit + 1 so the service can detect the next page.
      const page = await billers.listCatalog({ includeDisabled: true, limit: 1, cursor: ours[0] });
      expect(page).toHaveLength(2);
      expect(page.every((row) => row.billerId > ours[0])).toBe(true);
      expect(page[0].billerId < page[1].billerId).toBe(true);
    } finally {
      await prisma.serviceInputField.deleteMany({
        where: { service: { biller: { code: { in: codes } } } },
      });
      await prisma.billerService.deleteMany({ where: { biller: { code: { in: codes } } } });
      await prisma.biller.deleteMany({ where: { code: { in: codes } } });
      await prisma.$disconnect();
    }
  });

  it('S5-CATALOG-02 - findOwned returns only the matching biller service', async () => {
    const prisma = new S5Prisma(config);
    const billers = new PrismaBillerRepository(prisma);
    const services = new PrismaBillerServiceRepository(prisma);
    const codeA = `OWN${unique()}`.slice(0, 30);
    const codeB = `OWN${unique()}`.slice(0, 30);

    try {
      const billerA = await billers.create({
        code: codeA,
        name: 'Owner A',
        protocol: 'REST_JSON',
        adapterKey: 'owner-a',
        timeoutMs: 5000,
        settlementCycle: 'REAL_TIME',
      });
      const billerB = await billers.create({
        code: codeB,
        name: 'Owner B',
        protocol: 'REST_JSON',
        adapterKey: 'owner-b',
        timeoutMs: 5000,
        settlementCycle: 'REAL_TIME',
      });
      const serviceA = await services.create({
        biller: { connect: { billerId: billerA.billerId } },
        code: 'PREPAID',
        name: 'Prepaid',
      });

      await expect(services.findOwned(billerA.billerId, serviceA.serviceId)).resolves.toMatchObject(
        {
          serviceId: serviceA.serviceId,
          billerId: billerA.billerId,
        },
      );
      await expect(services.findOwned(billerB.billerId, serviceA.serviceId)).resolves.toBeNull();
      await expect(
        services.findOwned(billerA.billerId, '99999999-9999-4999-8999-999999999999'),
      ).resolves.toBeNull();
    } finally {
      await prisma.billerService.deleteMany({
        where: { biller: { code: { in: [codeA, codeB] } } },
      });
      await prisma.biller.deleteMany({ where: { code: { in: [codeA, codeB] } } });
      await prisma.$disconnect();
    }
  });

  it('S5-CATALOG-01 - findAll returns enabled billers in deterministic order', async () => {
    const prisma = new S5Prisma(config);
    const repository = new PrismaBillerRepository(prisma);
    const suffix = unique().slice(-12);
    const codes = [`AA${suffix}`, `BB${suffix}`, `CC${suffix}`];

    try {
      for (const [index, code] of codes.entries()) {
        await repository.create({
          code,
          name: `Catalog ${index}`,
          protocol: 'REST_JSON',
          adapterKey: 'catalog',
          timeoutMs: 5_000,
          settlementCycle: 'REAL_TIME',
          enabled: index !== 2,
        });
      }

      const ours = (await repository.findAll()).filter((row) => codes.includes(row.code));
      expect(ours.map((row) => row.code)).toEqual([codes[0], codes[1]]);
      expect(ours.every((row) => row.enabled)).toBe(true);
    } finally {
      await prisma.biller.deleteMany({ where: { code: { in: codes } } });
      await prisma.$disconnect();
    }
  });

  it('S5-CATALOG-02 - findByBiller and findByService return metadata', async () => {
    const prisma = new S5Prisma(config);
    const billers = new PrismaBillerRepository(prisma);
    const services = new PrismaBillerServiceRepository(prisma);
    const fields = new PrismaServiceInputFieldRepository(prisma);
    const code = `FIELDS${unique()}`.slice(0, 30);

    try {
      const biller = await billers.create({
        code,
        name: 'Field Biller',
        protocol: 'REST_JSON',
        adapterKey: 'fields',
        timeoutMs: 5_000,
        settlementCycle: 'REAL_TIME',
      });
      const service = await services.create({
        biller: { connect: { billerId: biller.billerId } },
        code: 'ELECTRICITY',
        name: 'Electricity',
      });
      await fields.create({
        service: { connect: { serviceId: service.serviceId } },
        fieldName: 'meter',
        dataType: 'STRING',
        required: true,
        displayOrder: 2,
      });
      await fields.create({
        service: { connect: { serviceId: service.serviceId } },
        fieldName: 'phone',
        dataType: 'PHONE',
        required: true,
        displayOrder: 1,
      });

      await expect(services.findByBiller(biller.billerId)).resolves.toEqual([
        expect.objectContaining({ serviceId: service.serviceId }),
      ]);
      const ordered = await fields.findByService(service.serviceId);
      expect(ordered.map((field) => field.displayOrder)).toEqual([1, 2]);
    } finally {
      await prisma.serviceInputField.deleteMany({ where: { service: { biller: { code } } } });
      await prisma.billerService.deleteMany({ where: { biller: { code } } });
      await prisma.biller.deleteMany({ where: { code } });
      await prisma.$disconnect();
    }
  });

  it('S5-CATALOG-03 - writer commits biller tree, audit and idempotency together', async () => {
    const prisma = new S5Prisma(config);
    const writer = new PrismaBillerCatalogWriter(prisma);
    const code = `ADM${unique()}`.slice(0, 32).toUpperCase();
    const actorId = randomUUID();
    const idempotencyKey = `idem-${unique()}`.slice(0, 120);
    const occurredAt = now();
    const retentionUntil = new Date(occurredAt);
    retentionUntil.setFullYear(retentionUntil.getFullYear() + 7);

    const input = {
      command: {
        code,
        name: 'Admin Biller',
        protocol: 'REST_JSON' as const,
        adapterKey: 'admin',
        timeoutMs: 5_000,
        settlementCycle: 'REAL_TIME' as const,
        services: [
          {
            code: 'SVC',
            name: 'Svc',
            enabled: true,
            fields: [
              {
                fieldName: 'meter',
                dataType: 'STRING' as const,
                required: true,
                validationRegex: '^[0-9]+$',
                displayOrder: 1,
              },
            ],
          },
        ],
      },
      audit: {
        actorType: 'STAFF' as const,
        actorId,
        actorLabel: 'STAFF:test',
        action: 'ADMIN_CREATE_BILLER',
        entityType: 'biller',
        occurredAt,
        retentionUntil,
      },
      idempotency: {
        actorType: 'STAFF' as const,
        actorId,
        endpoint: 'POST /admin/billers',
        idempotencyKey,
        payloadHash: 'a'.repeat(64),
        startedAt: occurredAt,
        retentionUntil,
      },
    };

    try {
      const result = await writer.create(input);
      expect(result.replayed).toBe(false);
      expect(result.biller).toMatchObject({ code, enabled: true });
      expect(result.biller.services[0]?.fields.map((field) => field.fieldName)).toEqual(['meter']);

      await expect(
        prisma.auditRecord.count({ where: { actorId, action: 'ADMIN_CREATE_BILLER' } }),
      ).resolves.toBe(1);
      await expect(
        prisma.idempotencyRecord.findUnique({
          where: {
            actorType_actorId_endpoint_idempotencyKey: {
              actorType: 'STAFF',
              actorId,
              endpoint: 'POST /admin/billers',
              idempotencyKey,
            },
          },
        }),
      ).resolves.toMatchObject({ status: 'COMPLETED', responseStatus: 201 });

      const replay = await writer.create(input);
      expect(replay.replayed).toBe(true);
      expect(replay.biller.billerId).toBe(result.biller.billerId);

      const disableAudit = { ...input.audit, action: 'ADMIN_DISABLE_BILLER' };
      const disabled = await writer.disable({
        billerId: result.biller.billerId,
        audit: disableAudit,
      });
      expect(disabled?.enabled).toBe(false);
      const again = await writer.disable({
        billerId: result.biller.billerId,
        audit: disableAudit,
      });
      expect(again?.enabled).toBe(false);

      await expect(
        prisma.auditRecord.count({ where: { actorId, action: 'ADMIN_DISABLE_BILLER' } }),
      ).resolves.toBe(1);
      await expect(
        prisma.biller.findUnique({ where: { billerId: result.biller.billerId } }),
      ).resolves.toMatchObject({ enabled: false });
    } finally {
      await prisma.auditRecord.deleteMany({ where: { actorId } });
      await prisma.idempotencyRecord.deleteMany({ where: { actorId } });
      await prisma.serviceInputField.deleteMany({ where: { service: { biller: { code } } } });
      await prisma.billerService.deleteMany({ where: { biller: { code } } });
      await prisma.biller.deleteMany({ where: { code } });
      await prisma.$disconnect();
    }
  });

  it('S5-CATALOG-03 - a duplicate biller code rolls back the whole create', async () => {
    const prisma = new S5Prisma(config);
    const writer = new PrismaBillerCatalogWriter(prisma);
    const code = `DUP${unique()}`.slice(0, 32).toUpperCase();
    const actorId = randomUUID();
    const secondActor = randomUUID();
    const occurredAt = now();
    const retentionUntil = new Date(occurredAt);
    retentionUntil.setFullYear(retentionUntil.getFullYear() + 7);
    const baseAudit = {
      actorType: 'STAFF' as const,
      actorLabel: 'STAFF:test',
      action: 'ADMIN_CREATE_BILLER',
      entityType: 'biller',
      occurredAt,
      retentionUntil,
    };
    const command = {
      code,
      name: 'Duplicate Biller',
      protocol: 'REST_JSON' as const,
      adapterKey: 'dup',
      timeoutMs: 5_000,
      settlementCycle: 'REAL_TIME' as const,
      services: [
        {
          code: 'SVC',
          name: 'Svc',
          enabled: true,
          fields: [
            {
              fieldName: 'meter',
              dataType: 'STRING' as const,
              required: true,
              displayOrder: 1,
            },
          ],
        },
      ],
    };

    try {
      await writer.create({
        command,
        audit: { ...baseAudit, actorId },
        idempotency: {
          actorType: 'STAFF',
          actorId,
          endpoint: 'POST /admin/billers',
          idempotencyKey: `first-${unique()}`.slice(0, 120),
          payloadHash: 'b'.repeat(64),
          startedAt: occurredAt,
          retentionUntil,
        },
      });

      const secondKey = `second-${unique()}`.slice(0, 120);
      await expect(
        writer.create({
          command,
          audit: { ...baseAudit, actorId: secondActor },
          idempotency: {
            actorType: 'STAFF',
            actorId: secondActor,
            endpoint: 'POST /admin/billers',
            idempotencyKey: secondKey,
            payloadHash: 'c'.repeat(64),
            startedAt: occurredAt,
            retentionUntil,
          },
        }),
      ).rejects.toMatchObject({ response: { code: 'DUPLICATE_RESOURCE' } });

      await expect(prisma.biller.count({ where: { code } })).resolves.toBe(1);
      await expect(prisma.auditRecord.count({ where: { actorId: secondActor } })).resolves.toBe(0);
      await expect(
        prisma.idempotencyRecord.count({ where: { idempotencyKey: secondKey } }),
      ).resolves.toBe(0);
    } finally {
      await prisma.auditRecord.deleteMany({ where: { actorId: { in: [actorId, secondActor] } } });
      await prisma.idempotencyRecord.deleteMany({
        where: { actorId: { in: [actorId, secondActor] } },
      });
      await prisma.serviceInputField.deleteMany({ where: { service: { biller: { code } } } });
      await prisma.billerService.deleteMany({ where: { biller: { code } } });
      await prisma.biller.deleteMany({ where: { code } });
      await prisma.$disconnect();
    }
  });

  it('S5-CATALOG-04 - writer updates biller metadata and writes audit', async () => {
    const prisma = new S5Prisma(config);
    const writer = new PrismaBillerCatalogWriter(prisma);
    const code = `UPD${unique()}`.slice(0, 32).toUpperCase();
    const actorId = randomUUID();
    const occurredAt = now();
    const retentionUntil = new Date(occurredAt);
    retentionUntil.setFullYear(retentionUntil.getFullYear() + 7);

    const createInput = {
      command: {
        code,
        name: 'Original Name',
        protocol: 'REST_JSON' as const,
        adapterKey: 'upd',
        timeoutMs: 5_000,
        settlementCycle: 'REAL_TIME' as const,
        services: [
          {
            code: 'SVC',
            name: 'Svc',
            enabled: true,
            fields: [
              {
                fieldName: 'meter',
                dataType: 'STRING' as const,
                required: true,
                displayOrder: 1,
              },
            ],
          },
        ],
      },
      audit: {
        actorType: 'STAFF' as const,
        actorId,
        actorLabel: 'STAFF:test',
        action: 'ADMIN_CREATE_BILLER',
        entityType: 'biller',
        occurredAt,
        retentionUntil,
      },
    };

    try {
      const created = await writer.create(createInput);
      expect(created.biller.name).toBe('Original Name');

      const updateAudit = {
        actorType: 'STAFF' as const,
        actorId,
        actorLabel: 'STAFF:test',
        action: 'ADMIN_UPDATE_BILLER',
        entityType: 'biller',
        occurredAt: new Date(),
        retentionUntil,
      };
      const updated = await writer.update({
        billerId: created.biller.billerId,
        command: { name: 'Updated Name', timeoutMs: 8000 },
        audit: updateAudit,
      });
      expect(updated?.name).toBe('Updated Name');
      expect(updated?.timeoutMs).toBe(8000);

      await expect(
        prisma.auditRecord.count({ where: { actorId, action: 'ADMIN_UPDATE_BILLER' } }),
      ).resolves.toBe(1);
    } finally {
      await prisma.auditRecord.deleteMany({ where: { actorId } });
      await prisma.idempotencyRecord.deleteMany({ where: { actorId } });
      await prisma.serviceInputField.deleteMany({ where: { service: { biller: { code } } } });
      await prisma.billerService.deleteMany({ where: { biller: { code } } });
      await prisma.biller.deleteMany({ where: { code } });
      await prisma.$disconnect();
    }
  });

  it('S5-CATALOG-04 - writer update returns null for unknown biller and writes no audit', async () => {
    const prisma = new S5Prisma(config);
    const writer = new PrismaBillerCatalogWriter(prisma);
    const actorId = randomUUID();
    const occurredAt = now();
    const retentionUntil = new Date(occurredAt);
    retentionUntil.setFullYear(retentionUntil.getFullYear() + 7);
    const updateAudit = {
      actorType: 'STAFF' as const,
      actorId,
      actorLabel: 'STAFF:test',
      action: 'ADMIN_UPDATE_BILLER',
      entityType: 'biller',
      occurredAt,
      retentionUntil,
    };

    try {
      const updated = await writer.update({
        billerId: '11111111-1111-4111-8111-111111111111',
        command: { name: 'Updated Name' },
        audit: updateAudit,
      });
      expect(updated).toBeNull();
      await expect(
        prisma.auditRecord.count({ where: { actorId, action: 'ADMIN_UPDATE_BILLER' } }),
      ).resolves.toBe(0);
    } finally {
      await prisma.$disconnect();
    }
  });

  it('S1-HOOK-01 - insertIfAbsent deduplicates and markStatus changes state', async () => {
    const prisma = new S5Prisma(config);
    const repository = new PrismaBillerEventRepository(prisma);
    const code = `EVENT${unique()}`.slice(0, 30);
    const eventId = `evt-${unique()}`;

    try {
      const biller = await prisma.biller.create({
        data: {
          code,
          name: 'Event Biller',
          protocol: 'REST_JSON',
          adapterKey: 'events',
          timeoutMs: 5_000,
          settlementCycle: 'REAL_TIME',
        },
      });
      const event = {
        billerId: biller.billerId,
        eventId,
        nonce: `nonce-${unique()}`,
        payloadHash: 'e'.repeat(64),
        paymentRef: 'PL-1',
        eventAt: now(),
        signatureVerifiedAt: null,
        status: 'RECEIVED' as const,
        receivedAt: now(),
        consumedAt: null,
      };

      const first = await repository.insertIfAbsent(event);
      const second = await repository.insertIfAbsent(event);
      expect(second.eventId).toBe(first.eventId);
      await expect(
        prisma.billerEvent.count({ where: { billerId: biller.billerId } }),
      ).resolves.toBe(1);

      await repository.markStatus(biller.billerId, eventId, 'CONSUMED');
      await expect(
        repository.findByBillerAndEvent(biller.billerId, eventId),
      ).resolves.toMatchObject({ status: 'CONSUMED' });
    } finally {
      await prisma.billerEvent.deleteMany({ where: { biller: { code } } });
      await prisma.biller.deleteMany({ where: { code } });
      await prisma.$disconnect();
    }
  });

  it('S6-NOTIFY-01 - findByDedupKey is unique and findDue selects pending tasks', async () => {
    const prisma = new S6Prisma(config);
    const repository = new PrismaNotificationTaskRepository(prisma);
    const dedupKey = `s6:${unique()}`;

    try {
      const created = await repository.create({
        eventKey: 'payment.completed',
        channel: 'SMS',
        dedupKey,
        status: 'PENDING',
        nextDueAt: new Date(Date.now() - 1_000),
      });

      await expect(repository.findByDedupKey(dedupKey)).resolves.toMatchObject({
        notificationId: created.notificationId,
      });
      await expect(repository.findDue(now())).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ notificationId: created.notificationId }),
        ]),
      );
      await expect(repository.findById(created.notificationId)).resolves.toMatchObject({
        dedupKey,
      });
    } finally {
      await prisma.notificationTask.deleteMany({ where: { dedupKey } });
      await prisma.$disconnect();
    }
  });

  it('S7-RECON-01 - findByBillerAndDate and findByDate return the matching run', async () => {
    const prisma = new S7Prisma(config);
    const records = new PrismaSettlementRecordRepository(prisma);
    const runs = new PrismaReconciliationRunRepository(prisma);
    const billerId = randomUUID();
    const businessDate = new Date('2026-12-13');
    const fileName = `s7-${unique()}.csv`;

    try {
      const record = await records.create({
        billerId,
        fileName,
        businessDate,
        checksum: 'f'.repeat(64),
        totalEgp: '100.00',
        status: 'IMPORTED',
      });
      await expect(records.findByBillerAndDate(billerId, businessDate)).resolves.toMatchObject({
        settlementRecordId: record.settlementRecordId,
      });

      const run = await runs.create({
        runNo: 1,
        settlementRecordId: record.settlementRecordId,
        billerId,
        businessDate,
        status: 'RUNNING',
        startedAt: now(),
      });
      await expect(runs.findByDate(businessDate, billerId)).resolves.toEqual([
        expect.objectContaining({ runId: run.runId }),
      ]);
      await expect(
        runs.save({ ...run, status: 'COMPLETED', completedAt: now() }),
      ).resolves.toMatchObject({ status: 'COMPLETED' });
    } finally {
      await prisma.reconciliationRun.deleteMany({ where: { billerId } });
      await prisma.settlementRecord.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S7-RECON-03 - findByRun filters by status', async () => {
    const prisma = new S7Prisma(config);
    const records = new PrismaSettlementRecordRepository(prisma);
    const runs = new PrismaReconciliationRunRepository(prisma);
    const discrepancies = new PrismaReconciliationDiscrepancyRepository(prisma);
    const billerId = randomUUID();
    const businessDate = new Date('2026-12-14');
    const fileName = `s7-run-${unique()}.csv`;

    try {
      const record = await records.create({
        billerId,
        fileName,
        businessDate,
        checksum: 'a'.repeat(64),
        totalEgp: '50.00',
        status: 'IMPORTED',
      });
      const run = await runs.create({
        runNo: 1,
        settlementRecordId: record.settlementRecordId,
        billerId,
        businessDate,
        status: 'RUNNING',
        startedAt: now(),
      });
      await discrepancies.create({
        run: { connect: { runId: run.runId } },
        billerId,
        paymentRef: `PL-${unique()}`,
        discrepancyType: 'MISSING',
        status: 'OPEN',
        detectedAt: now(),
      });
      await discrepancies.create({
        run: { connect: { runId: run.runId } },
        billerId,
        paymentRef: `PL-${unique()}`,
        discrepancyType: 'AMOUNT_MISMATCH',
        status: 'RESOLVED',
        detectedAt: now(),
      });

      const open = await discrepancies.findByRun(run.runId, 'OPEN');
      expect(open).toHaveLength(1);
      expect(open[0]).toMatchObject({ status: 'OPEN', discrepancyType: 'MISSING' });
    } finally {
      await prisma.reconciliationDiscrepancy.deleteMany({ where: { billerId } });
      await prisma.reconciliationRun.deleteMany({ where: { billerId } });
      await prisma.settlementRecord.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S7-ANALYTICS-01 - aggregateDaily sums the S7 projection for a biller/date', async () => {
    const prisma = new S7Prisma(config);
    const repository = new PrismaPaymentAnalyticsRepository(prisma);
    const billerId = randomUUID();
    const otherBillerId = randomUUID();
    const occurredAt = new Date('2026-12-13T10:00:00.000Z');
    const prefix = `s7-${unique()}`;

    try {
      await prisma.reconProjection.createMany({
        data: [
          {
            aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
            aggregateId: `${prefix}-1`,
            eventId: randomUUID(),
            eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
            payload: {
              billerId,
              state: 'COMPLETED',
              paymentCount: 1,
              paymentAmountEgp: '10.00',
              feeEgp: '0.50',
              commissionEgp: '0.20',
            },
            occurredAt,
            asOf: occurredAt,
          },
          {
            aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
            aggregateId: `${prefix}-2`,
            eventId: randomUUID(),
            eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
            payload: {
              billerId,
              state: 'COMPLETED',
              paymentCount: 2,
              paymentAmountEgp: '5.00',
              feeEgp: '0.25',
              commissionEgp: '0.10',
            },
            occurredAt,
            asOf: occurredAt,
          },
          {
            aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
            aggregateId: `${prefix}-3`,
            eventId: randomUUID(),
            eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
            payload: {
              billerId: otherBillerId,
              state: 'COMPLETED',
              paymentCount: 9,
              paymentAmountEgp: '99.00',
              feeEgp: '9.00',
              commissionEgp: '9.00',
            },
            occurredAt,
            asOf: occurredAt,
          },
        ],
      });

      const { rows, asOf, lagSeconds } = await repository.aggregateDaily(
        new Date('2026-12-13T00:00:00.000Z'),
        new Date('2026-12-14T00:00:00.000Z'),
        billerId,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ billerId, state: 'COMPLETED', paymentCount: 3 });
      expect(rows[0].paymentAmountEgp.amount).toBe('15.00');
      expect(rows[0].feeEgp.amount).toBe('0.75');
      expect(rows[0].commissionEgp.amount).toBe('0.30');
      expect(asOf).toEqual(occurredAt);
      expect(lagSeconds).toBe(0);
    } finally {
      await prisma.reconProjection.deleteMany({ where: { aggregateId: { startsWith: prefix } } });
      await prisma.$disconnect();
    }
  });
});
