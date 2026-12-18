import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaAccountBlockRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/account-block.repository';
import { AccountBlockService } from '../../apps/s2-account-ledger/src/account-ledger/account-block-service.service';
import { AccountsWalletService } from '../../apps/s2-account-ledger/src/account-ledger/accounts-wallet.service';
import { PrismaIdempotencyRecordRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-idempotency-record.repository';
import { PrismaRegistrationUnitOfWork } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-unit-of-work';
import { PrismaTopUpRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-top-up.repository';
import type { ActorContext } from '../../apps/s2-account-ledger/src/account-ledger/actor-context';
import type { RegistrationService } from '../../apps/s2-account-ledger/src/account-ledger/registration.service';
import type { UpgradeTierService } from '../../apps/s2-account-ledger/src/account-ledger/upgrade-tier.service';
import type { WalletService } from '../../apps/s2-account-ledger/src/account-ledger/wallet-service.service';
import type { TopUpService } from '../../apps/s2-account-ledger/src/account-ledger/top-up-service.service';

/**
 * S2-3 evidence against a migrated Postgres.
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;
describeDb('S2-3 block on Postgres', () => {
  it('S2-WALLET-06/07 - block sets BLOCKED, unblock restores ACTIVE and both write audit', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaAccountBlockRepository(prisma);
    const staffId = randomUUID();
    const customerId = randomUUID();
    const actor = { staffId, label: 'support:integration' };

    try {
      await prisma.staffUser.create({
        data: {
          staffId,
          email: `support-${staffId}@example.com`,
          fullName: 'Integration Support',
          role: 'SUPPORT',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.customer.create({
        data: {
          customerId,
          phone: `015${Date.now().toString().slice(-8)}`,
          fullName: 'Blocked Customer',
          nationalIdHash: 'e'.repeat(64),
          verificationTier: 'BASIC',
          accountStatus: 'ACTIVE',
        },
      });

      const blocked = await repository.block({
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        reasonCode: 'FRAUD_REVIEW',
        reasonText: 'Suspicious activity.',
        blockedUntil: null,
        actor,
      });
      expect(blocked.kind).toBe('blocked');
      await expect(prisma.customer.findUnique({ where: { customerId } })).resolves.toMatchObject({
        accountStatus: 'BLOCKED',
      });

      const unblocked = await repository.unblock({
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        reasonText: 'Review completed.',
        actor,
      });
      expect(unblocked.kind).toBe('unblocked');
      await expect(prisma.customer.findUnique({ where: { customerId } })).resolves.toMatchObject({
        accountStatus: 'ACTIVE',
      });
      await expect(prisma.accountBlock.count({ where: { customerId } })).resolves.toBe(1);
      await expect(prisma.auditRecord.count({ where: { actorId: staffId } })).resolves.toBe(2);
    } finally {
      await prisma.accountBlock.deleteMany({ where: { customerId } });
      await prisma.auditRecord.deleteMany({ where: { actorId: staffId } });
      await prisma.customer.deleteMany({ where: { customerId } });
      await prisma.staffUser.updateMany({
        where: { staffId },
        data: { accountStatus: 'DISABLED' },
      });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-06 - an expired block restores ACTIVE and does not block top-ups', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaAccountBlockRepository(prisma);
    const staffId = randomUUID();
    const customerId = randomUUID();
    const walletId = randomUUID();
    const actor = { staffId, label: 'support:integration' };

    try {
      await prisma.staffUser.create({
        data: {
          staffId,
          email: `support-${staffId}@example.com`,
          fullName: 'Integration Support',
          role: 'SUPPORT',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.customer.create({
        data: {
          customerId,
          phone: `016${Date.now().toString().slice(-8)}`,
          fullName: 'Expired Block Customer',
          nationalIdHash: 'f'.repeat(64),
          verificationTier: 'BASIC',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.wallet.create({
        data: {
          walletId,
          customerId,
          walletType: 'CUSTOMER_WALLET',
          currency: 'EGP',
          accountStatus: 'ACTIVE',
        },
      });

      await repository.block({
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        reasonCode: 'TEMP_REVIEW',
        reasonText: 'Temporary block.',
        blockedUntil: new Date(Date.now() - 60_000),
        actor,
      });
      await expect(prisma.customer.findUnique({ where: { customerId } })).resolves.toMatchObject({
        accountStatus: 'BLOCKED',
      });

      await expect(repository.findActive('CUSTOMER', customerId)).resolves.toBeNull();
      await expect(prisma.customer.findUnique({ where: { customerId } })).resolves.toMatchObject({
        accountStatus: 'ACTIVE',
      });
      await expect(new PrismaTopUpRepository(prisma).findWallet(walletId)).resolves.toMatchObject({
        ownerStatus: 'ACTIVE',
      });
      await expect(
        prisma.auditRecord.count({
          where: { action: 'ACCOUNT_BLOCK_EXPIRED', entityId: customerId },
        }),
      ).resolves.toBe(1);
    } finally {
      await prisma.accountBlock.deleteMany({ where: { customerId } });
      await prisma.auditRecord.deleteMany({
        where: { OR: [{ actorId: staffId }, { entityId: customerId }] },
      });
      await prisma.wallet.deleteMany({ where: { walletId } });
      await prisma.customer.deleteMany({ where: { customerId } });
      await prisma.staffUser.updateMany({
        where: { staffId },
        data: { accountStatus: 'DISABLED' },
      });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-06 - concurrent blocks with different keys create one active block', async () => {
    const prisma = new PrismaService(config);
    const staffId = randomUUID();
    const customerId = randomUUID();

    try {
      await prisma.staffUser.create({
        data: {
          staffId,
          email: `support-${staffId}@example.com`,
          fullName: 'Integration Support',
          role: 'SUPPORT',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.customer.create({
        data: {
          customerId,
          phone: `017${Date.now().toString().slice(-8)}`,
          fullName: 'Concurrent Block Customer',
          nationalIdHash: '1'.repeat(64),
          verificationTier: 'BASIC',
          accountStatus: 'ACTIVE',
        },
      });

      const service = new AccountsWalletService(
        {} as RegistrationService,
        {} as UpgradeTierService,
        {} as WalletService,
        {} as TopUpService,
        new AccountBlockService(new PrismaAccountBlockRepository(prisma)),
        new PrismaIdempotencyRecordRepository(prisma),
        new PrismaRegistrationUnitOfWork(prisma),
      );
      const actor: ActorContext = {
        actorId: staffId,
        actorType: 'STAFF',
        roles: ['SUPPORT'],
        sessionId: randomUUID(),
      };
      const request = {
        subjectType: 'CUSTOMER' as const,
        reasonCode: 'FRAUD_REVIEW',
        reasonText: 'Concurrent requests.',
      };

      const results = await Promise.allSettled([
        service.blockAccount(customerId, request, 'key-aaaa', actor),
        service.blockAccount(customerId, request, 'key-bbbb', actor),
      ]);

      const outcomes = results.map((result) =>
        result.status === 'fulfilled' ? 'fulfilled' : (result.reason as Error).message,
      );
      expect(outcomes).toContain('fulfilled');
      await expect(
        prisma.accountBlock.count({ where: { customerId, active: true } }),
      ).resolves.toBe(1);
      await expect(prisma.customer.findUnique({ where: { customerId } })).resolves.toMatchObject({
        accountStatus: 'BLOCKED',
      });
    } finally {
      await prisma.accountBlock.deleteMany({ where: { customerId } });
      await prisma.auditRecord.deleteMany({
        where: { OR: [{ actorId: staffId }, { entityId: customerId }] },
      });
      await prisma.idempotencyRecord.deleteMany({ where: { actorId: staffId } });
      await prisma.customer.deleteMany({ where: { customerId } });
      await prisma.staffUser.updateMany({
        where: { staffId },
        data: { accountStatus: 'DISABLED' },
      });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-06 - concurrent expiry calls write one SYSTEM audit record', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaAccountBlockRepository(prisma);
    const staffId = randomUUID();
    const customerId = randomUUID();
    const actor = { staffId, label: 'support:integration' };

    try {
      await prisma.staffUser.create({
        data: {
          staffId,
          email: `support-${staffId}@example.com`,
          fullName: 'Integration Support',
          role: 'SUPPORT',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.customer.create({
        data: {
          customerId,
          phone: `018${Date.now().toString().slice(-8)}`,
          fullName: 'Concurrent Expiry Customer',
          nationalIdHash: '2'.repeat(64),
          verificationTier: 'BASIC',
          accountStatus: 'ACTIVE',
        },
      });
      await repository.block({
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        reasonCode: 'TEMP_REVIEW',
        reasonText: 'Temporary block.',
        blockedUntil: new Date(Date.now() - 60_000),
        actor,
      });

      await Promise.all([
        repository.findActive('CUSTOMER', customerId),
        repository.findActive('CUSTOMER', customerId),
      ]);

      await expect(
        prisma.auditRecord.count({
          where: { action: 'ACCOUNT_BLOCK_EXPIRED', entityId: customerId },
        }),
      ).resolves.toBe(1);
      await expect(prisma.customer.findUnique({ where: { customerId } })).resolves.toMatchObject({
        accountStatus: 'ACTIVE',
      });
    } finally {
      await prisma.accountBlock.deleteMany({ where: { customerId } });
      await prisma.auditRecord.deleteMany({
        where: { OR: [{ actorId: staffId }, { entityId: customerId }] },
      });
      await prisma.customer.deleteMany({ where: { customerId } });
      await prisma.staffUser.updateMany({
        where: { staffId },
        data: { accountStatus: 'DISABLED' },
      });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-06 - a still-active second block keeps the account BLOCKED', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaAccountBlockRepository(prisma);
    const staffId = randomUUID();
    const customerId = randomUUID();
    const actor = { staffId, label: 'support:integration' };

    try {
      await prisma.staffUser.create({
        data: {
          staffId,
          email: `support-${staffId}@example.com`,
          fullName: 'Integration Support',
          role: 'SUPPORT',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.customer.create({
        data: {
          customerId,
          phone: `019${Date.now().toString().slice(-8)}`,
          fullName: 'Two Blocks Customer',
          nationalIdHash: '3'.repeat(64),
          verificationTier: 'BASIC',
          accountStatus: 'ACTIVE',
        },
      });

      await repository.block({
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        reasonCode: 'TEMP_REVIEW',
        reasonText: 'Expired block.',
        blockedUntil: new Date(Date.now() - 60_000),
        actor,
      });
      const second = await repository.block({
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        reasonCode: 'FRAUD_REVIEW',
        reasonText: 'Still active.',
        blockedUntil: new Date(Date.now() + 60_000),
        actor,
      });
      expect(second.kind).toBe('blocked');

      const active = await repository.findActive('CUSTOMER', customerId);
      expect(active).not.toBeNull();
      await expect(prisma.customer.findUnique({ where: { customerId } })).resolves.toMatchObject({
        accountStatus: 'BLOCKED',
      });
      await expect(
        prisma.auditRecord.count({
          where: { action: 'ACCOUNT_BLOCK_EXPIRED', entityId: customerId },
        }),
      ).resolves.toBe(1);
    } finally {
      await prisma.accountBlock.deleteMany({ where: { customerId } });
      await prisma.auditRecord.deleteMany({
        where: { OR: [{ actorId: staffId }, { entityId: customerId }] },
      });
      await prisma.customer.deleteMany({ where: { customerId } });
      await prisma.staffUser.updateMany({
        where: { staffId },
        data: { accountStatus: 'DISABLED' },
      });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-06 - an expired agent block restores the agent ACTIVE', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaAccountBlockRepository(prisma);
    const staffId = randomUUID();
    const agentId = randomUUID();
    const actor = { staffId, label: 'support:integration' };

    try {
      await prisma.staffUser.create({
        data: {
          staffId,
          email: `support-${staffId}@example.com`,
          fullName: 'Integration Support',
          role: 'SUPPORT',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.agent.create({
        data: {
          agentId,
          terminalId: `T-${agentId.slice(0, 8)}`,
          businessName: 'Expired Block Agent',
          phone: '01000000000',
          accountStatus: 'ACTIVE',
        },
      });
      await repository.block({
        subjectType: 'AGENT',
        subjectId: agentId,
        reasonCode: 'TEMP_REVIEW',
        reasonText: 'Temporary agent block.',
        blockedUntil: new Date(Date.now() - 60_000),
        actor,
      });

      await expect(repository.findActive('AGENT', agentId)).resolves.toBeNull();
      await expect(prisma.agent.findUnique({ where: { agentId } })).resolves.toMatchObject({
        accountStatus: 'ACTIVE',
      });
      await expect(
        prisma.auditRecord.count({
          where: { action: 'ACCOUNT_BLOCK_EXPIRED', entityId: agentId },
        }),
      ).resolves.toBe(1);
    } finally {
      await prisma.accountBlock.deleteMany({ where: { agentId } });
      await prisma.auditRecord.deleteMany({
        where: { OR: [{ actorId: staffId }, { entityId: agentId }] },
      });
      await prisma.agent.deleteMany({ where: { agentId } });
      await prisma.staffUser.updateMany({
        where: { staffId },
        data: { accountStatus: 'DISABLED' },
      });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-06/07 - concurrent block and unblock cannot leave BLOCKED with no active block', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaAccountBlockRepository(prisma);
    const staffId = randomUUID();
    const customerId = randomUUID();
    const actor = { staffId, label: 'support:integration' };

    try {
      await prisma.staffUser.create({
        data: {
          staffId,
          email: `support-${staffId}@example.com`,
          fullName: 'Integration Support',
          role: 'SUPPORT',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.customer.create({
        data: {
          customerId,
          phone: `020${Date.now().toString().slice(-8)}`,
          fullName: 'Race Customer',
          nationalIdHash: '4'.repeat(64),
          verificationTier: 'BASIC',
          accountStatus: 'ACTIVE',
        },
      });
      await repository.block({
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        reasonCode: 'FRAUD_REVIEW',
        reasonText: 'Initial block.',
        blockedUntil: null,
        actor,
      });

      await Promise.allSettled([
        repository.unblock({
          subjectType: 'CUSTOMER',
          subjectId: customerId,
          reasonText: 'Concurrent unblock.',
          actor,
        }),
        repository.block({
          subjectType: 'CUSTOMER',
          subjectId: customerId,
          reasonCode: 'FRAUD_REVIEW',
          reasonText: 'Concurrent block.',
          blockedUntil: null,
          actor,
        }),
      ]);

      const active = await prisma.accountBlock.count({ where: { customerId, active: true } });
      const customer = await prisma.customer.findUnique({ where: { customerId } });
      expect(customer?.accountStatus).toBe(active > 0 ? 'BLOCKED' : 'ACTIVE');
    } finally {
      await prisma.accountBlock.deleteMany({ where: { customerId } });
      await prisma.auditRecord.deleteMany({
        where: { OR: [{ actorId: staffId }, { entityId: customerId }] },
      });
      await prisma.customer.deleteMany({ where: { customerId } });
      await prisma.staffUser.updateMany({
        where: { staffId },
        data: { accountStatus: 'DISABLED' },
      });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-07 - two concurrent unblocks audit the state change once', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaAccountBlockRepository(prisma);
    const staffId = randomUUID();
    const customerId = randomUUID();
    const actor = { staffId, label: 'support:integration' };

    try {
      await prisma.staffUser.create({
        data: {
          staffId,
          email: `support-${staffId}@example.com`,
          fullName: 'Integration Support',
          role: 'SUPPORT',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.customer.create({
        data: {
          customerId,
          phone: `021${Date.now().toString().slice(-8)}`,
          fullName: 'Double Unblock Customer',
          nationalIdHash: '5'.repeat(64),
          verificationTier: 'BASIC',
          accountStatus: 'ACTIVE',
        },
      });
      await repository.block({
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        reasonCode: 'FRAUD_REVIEW',
        reasonText: 'Initial block.',
        blockedUntil: null,
        actor,
      });

      await Promise.all([
        repository.unblock({
          subjectType: 'CUSTOMER',
          subjectId: customerId,
          reasonText: 'Unblock one.',
          actor,
        }),
        repository.unblock({
          subjectType: 'CUSTOMER',
          subjectId: customerId,
          reasonText: 'Unblock two.',
          actor,
        }),
      ]);

      await expect(
        prisma.auditRecord.count({ where: { action: 'ACCOUNT_UNBLOCK', actorId: staffId } }),
      ).resolves.toBe(1);
      await expect(prisma.customer.findUnique({ where: { customerId } })).resolves.toMatchObject({
        accountStatus: 'ACTIVE',
      });
    } finally {
      await prisma.accountBlock.deleteMany({ where: { customerId } });
      await prisma.auditRecord.deleteMany({
        where: { OR: [{ actorId: staffId }, { entityId: customerId }] },
      });
      await prisma.customer.deleteMany({ where: { customerId } });
      await prisma.staffUser.updateMany({
        where: { staffId },
        data: { accountStatus: 'DISABLED' },
      });
      await prisma.$disconnect();
    }
  });
});
