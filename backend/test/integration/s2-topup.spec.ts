import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaRegistrationDataRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-data.repository';
import { PrismaRegistrationUnitOfWork } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-unit-of-work';
import { PrismaIdempotencyRecordRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-idempotency-record.repository';
import { PrismaLedgerRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-ledger.repository';
import { PrismaTopUpRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-top-up.repository';
import { PrismaRegistrationAuditRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-audit.repository';
import { PrismaS2OutboxEventRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-outbox-event.repository';
import { TopUpService } from '../../apps/s2-account-ledger/src/account-ledger/top-up-service.service';
import {
  CardChargeCommand,
  CardGatewayOutcome,
  CardGatewayPort,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/card-gateway.port';

/**
 * S2-2 repository and service evidence against a migrated Postgres.
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;

class AuthorizedCards extends CardGatewayPort {
  async charge(_command: CardChargeCommand): Promise<CardGatewayOutcome> {
    return 'AUTHORIZED';
  }
  async getStatus(_chargeKey: string): Promise<CardGatewayOutcome> {
    return 'AUTHORIZED';
  }
}

describeDb('S2-2 top-up on Postgres', () => {
  it('S2-WALLET-05 - a repeated card request credits once and keeps ledger lines above the old max', async () => {
    const prisma = new PrismaService(config);
    const customerId = randomUUID();
    const walletId = randomUUID();
    const phone = `013${Date.now().toString().slice(-8)}`;
    const idempotencyKey = `it-${randomUUID()}`;

    try {
      await new PrismaRegistrationDataRepository(prisma).createRegistration(
        {
          actorId: customerId,
          phone,
          fullName: 'S2-2 Integration Customer',
          nationalIdHash: 'c'.repeat(64),
          walletId,
          occurredAt: new Date(),
        },
        prisma,
      );
      const maxBefore = (await prisma.ledgerLine.aggregate({ _max: { sequenceNo: true } }))._max
        .sequenceNo;

      const service = new TopUpService(
        new PrismaRegistrationUnitOfWork(prisma),
        new PrismaIdempotencyRecordRepository(prisma),
        new PrismaLedgerRepository(prisma),
        new PrismaTopUpRepository(prisma),
        new AuthorizedCards(),
        new PrismaRegistrationAuditRepository(prisma),
        new PrismaS2OutboxEventRepository(prisma),
      );
      const actor = { actorId: customerId, actorType: 'CUSTOMER' as const, roles: [] };
      const request = {
        source: 'CARD' as const,
        amountEgp: '50.00',
        card: { token: 'tok_integration', last4: '4242' },
      };

      const first = await service.topUp(walletId, request, idempotencyKey, actor);
      const second = await service.topUp(walletId, request, idempotencyKey, actor);

      expect(second).toEqual(first);
      expect(await prisma.topUp.count({ where: { walletId } })).toBe(1);
      expect(await prisma.idempotencyRecord.count({ where: { actorId: customerId } })).toBe(1);
      const projection = await prisma.walletBalanceProjection.findUnique({
        where: { walletId },
      });
      expect(projection?.availableEgp.toFixed(2)).toBe('50.00');

      const creditLine = await prisma.ledgerLine.findFirst({
        where: {
          transactionId: first.ledgerTransactionId,
          direction: 'CREDIT',
        },
      });
      expect(creditLine?.amountEgp.toFixed(2)).toBe('50.00');
      expect(creditLine!.sequenceNo > (maxBefore ?? 0n)).toBe(true);

      const lines = await prisma.ledgerLine.findMany({
        where: { transactionId: first.ledgerTransactionId },
      });
      const debit = lines.filter((line) => line.direction === 'DEBIT');
      const credit = lines.filter((line) => line.direction === 'CREDIT');
      expect(debit).toHaveLength(1);
      expect(credit).toHaveLength(1);
      expect(debit[0].amountEgp.equals(credit[0].amountEgp)).toBe(true);
    } finally {
      await cleanup(prisma, { customerId, agentId: null, walletId, floatWalletId: null });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-05 - agent cash debits the float and credits the customer exactly once', async () => {
    const prisma = new PrismaService(config);
    const customerId = randomUUID();
    const agentId = randomUUID();
    const walletId = randomUUID();
    const floatWalletId = randomUUID();
    const phone = `014${Date.now().toString().slice(-8)}`;
    const idempotencyKey = `it-${randomUUID()}`;

    try {
      await new PrismaRegistrationDataRepository(prisma).createRegistration(
        {
          actorId: customerId,
          phone,
          fullName: 'Agent Cash Customer',
          nationalIdHash: 'd'.repeat(64),
          walletId,
          occurredAt: new Date(),
        },
        prisma,
      );
      await prisma.agent.create({
        data: {
          agentId,
          terminalId: `T-${agentId.slice(0, 8)}`,
          businessName: 'Integration Agent',
          phone: '01000000000',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.wallet.create({
        data: {
          walletId: floatWalletId,
          agentId,
          walletType: 'AGENT_FLOAT',
          currency: 'EGP',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.ledgerAccount.create({
        data: {
          ledgerAccountId: randomUUID(),
          accountCode: `WL-${floatWalletId.replace(/-/g, '')}`,
          accountType: 'AGENT_FLOAT',
          walletId: floatWalletId,
          currency: 'EGP',
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.walletBalanceProjection.create({
        data: {
          walletId: floatWalletId,
          availableEgp: '1000.00',
          heldEgp: '0.00',
          sourcePosition: 0n,
          rebuiltAt: new Date(),
        },
      });

      const service = new TopUpService(
        new PrismaRegistrationUnitOfWork(prisma),
        new PrismaIdempotencyRecordRepository(prisma),
        new PrismaLedgerRepository(prisma),
        new PrismaTopUpRepository(prisma),
        new AuthorizedCards(),
        new PrismaRegistrationAuditRepository(prisma),
        new PrismaS2OutboxEventRepository(prisma),
      );
      const actor = { actorId: agentId, actorType: 'AGENT' as const, roles: [] };
      const request = {
        source: 'AGENT_CASH' as const,
        amountEgp: '250.00',
        customerId,
      };

      const first = await service.topUp(walletId, request, idempotencyKey, actor);
      const second = await service.topUp(walletId, request, idempotencyKey, actor);

      expect(second).toEqual(first);
      const floatProjection = await prisma.walletBalanceProjection.findUnique({
        where: { walletId: floatWalletId },
      });
      const targetProjection = await prisma.walletBalanceProjection.findUnique({
        where: { walletId },
      });
      expect(floatProjection?.availableEgp.toFixed(2)).toBe('750.00');
      expect(targetProjection?.availableEgp.toFixed(2)).toBe('250.00');
      expect(await prisma.topUp.count({ where: { walletId } })).toBe(1);
    } finally {
      await cleanup(prisma, { customerId, agentId, walletId, floatWalletId });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-05 - an idempotency claim is unique and reports a payload mismatch', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaIdempotencyRecordRepository(prisma);
    const actorId = randomUUID();
    const key = {
      actorType: 'CUSTOMER' as const,
      actorId,
      endpoint: 'POST /wallets/{walletId}/top-ups',
      key: `it-${randomUUID()}`,
    };
    const base = {
      ...key,
      startedAt: new Date(),
      retentionUntil: new Date(Date.now() + 86_400_000),
    };

    try {
      const first = await repository.claim({
        ...base,
        idempotencyId: randomUUID(),
        payloadHash: 'a'.repeat(64),
      });
      const second = await repository.claim({
        ...base,
        idempotencyId: randomUUID(),
        payloadHash: 'a'.repeat(64),
      });
      const mismatch = await repository.claim({
        ...base,
        idempotencyId: randomUUID(),
        payloadHash: 'b'.repeat(64),
      });

      expect(first.claimed).toBe(true);
      expect(second.claimed).toBe(false);
      expect(second.payloadHashMatches).toBe(true);
      expect(mismatch.payloadHashMatches).toBe(false);
      expect(await prisma.idempotencyRecord.count({ where: { actorId } })).toBe(1);
    } finally {
      await prisma.idempotencyRecord.deleteMany({ where: { actorId } });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-03 - a rebuilt balance subtracts active holds and includes fee debits', async () => {
    const prisma = new PrismaService(config);
    const customerId = randomUUID();
    const walletId = randomUUID();
    const transactionId = randomUUID();
    const phone = `018${Date.now().toString().slice(-8)}`;

    try {
      await new PrismaRegistrationDataRepository(prisma).createRegistration(
        {
          actorId: customerId,
          phone,
          fullName: 'Balance Rebuild Customer',
          nationalIdHash: 'f'.repeat(64),
          walletId,
          occurredAt: new Date(),
        },
        prisma,
      );
      const account = await prisma.ledgerAccount.findUnique({ where: { walletId } });
      await prisma.ledgerTransaction.create({
        data: {
          transactionId,
          reference: `BAL:${transactionId}`,
          transactionType: 'TOPUP',
          totalEgp: '1240.00',
          actorType: 'CUSTOMER',
          actorId: customerId,
          occurredAt: new Date(),
        },
      });
      await prisma.ledgerLine.createMany({
        data: [
          {
            lineId: randomUUID(),
            transactionId,
            ledgerAccountId: account!.ledgerAccountId,
            direction: 'CREDIT',
            effect: 'PRINCIPAL',
            amountEgp: '1000.00',
          },
          {
            lineId: randomUUID(),
            transactionId,
            ledgerAccountId: account!.ledgerAccountId,
            direction: 'DEBIT',
            effect: 'HOLD',
            amountEgp: '250.00',
          },
          {
            lineId: randomUUID(),
            transactionId,
            ledgerAccountId: account!.ledgerAccountId,
            direction: 'DEBIT',
            effect: 'FEE',
            amountEgp: '10.00',
          },
        ],
      });
      await prisma.fundHold.create({
        data: {
          holdId: randomUUID(),
          paymentRef: `HOLD-${randomUUID()}`.slice(0, 40),
          walletId,
          amountEgp: '250.00',
          status: 'ACTIVE',
        },
      });

      const balances = await new PrismaLedgerRepository(prisma).getBalances(walletId);

      expect(balances.availableEgp).toBe('740.00');
      expect(balances.heldEgp).toBe('250.00');
    } finally {
      await prisma.fundHold.deleteMany({ where: { walletId } });
      await prisma.ledgerLine.deleteMany({ where: { transactionId } });
      await prisma.ledgerTransaction.deleteMany({ where: { transactionId } });
      await prisma.walletBalanceProjection.deleteMany({ where: { walletId } });
      await prisma.ledgerAccount.deleteMany({ where: { walletId } });
      await prisma.wallet.deleteMany({ where: { walletId } });
      await prisma.customer.deleteMany({ where: { customerId } });
      await prisma.$disconnect();
    }
  });
});

async function cleanup(
  prisma: PrismaService,
  ids: {
    customerId: string;
    agentId: string | null;
    walletId: string;
    floatWalletId: string | null;
  },
): Promise<void> {
  const topUps = await prisma.topUp.findMany({ where: { walletId: ids.walletId } });
  const transactionIds = topUps.map((row) => row.ledgerTransactionId);
  await prisma.topUp.deleteMany({ where: { walletId: ids.walletId } });
  await prisma.ledgerLine.deleteMany({ where: { transactionId: { in: transactionIds } } });
  await prisma.ledgerTransaction.deleteMany({ where: { transactionId: { in: transactionIds } } });
  await prisma.auditRecord.deleteMany({
    where: { OR: [{ entityId: ids.walletId }, { actorId: ids.customerId }] },
  });
  await prisma.outboxEvent.deleteMany({
    where: { OR: [{ aggregateId: ids.walletId }, { aggregateId: ids.customerId }] },
  });
  await prisma.idempotencyRecord.deleteMany({
    where: { actorId: { in: [ids.customerId, ...(ids.agentId ? [ids.agentId] : [])] } },
  });
  for (const walletId of [ids.walletId, ids.floatWalletId].filter(Boolean) as string[]) {
    await prisma.walletBalanceProjection.deleteMany({ where: { walletId } });
    await prisma.ledgerAccount.deleteMany({ where: { walletId } });
    await prisma.wallet.deleteMany({ where: { walletId } });
  }
  await prisma.customer.deleteMany({ where: { customerId: ids.customerId } });
  if (ids.agentId) {
    await prisma.agent.deleteMany({ where: { agentId: ids.agentId } });
  }
}
