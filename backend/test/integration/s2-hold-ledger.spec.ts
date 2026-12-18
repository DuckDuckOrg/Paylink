import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaHoldLedgerRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-hold-ledger.repository';
import { PrismaLedgerRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-ledger.repository';
import { PrismaS2OutboxEventRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-outbox-event.repository';
import { PrismaRegistrationAuditRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-audit.repository';
import { PrismaRegistrationDataRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-data.repository';
import { PrismaRegistrationUnitOfWork } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-unit-of-work';
import { PrismaTopUpRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-top-up.repository';
import { PaymentHoldService } from '../../apps/s2-account-ledger/src/account-ledger/payment-hold.service';

const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);
const config = { get: () => url } as unknown as ConfigService;

describeDb('S2 hold/settle/release on Postgres', () => {
  const setupWallet = async (prisma: PrismaService, initialBalanceEgp: string) => {
    const customerId = randomUUID();
    const walletId = randomUUID();
    const phone = `014${Date.now().toString().slice(-8)}`;
    await new PrismaRegistrationDataRepository(prisma).createRegistration(
      {
        actorId: customerId,
        phone,
        fullName: 'Hold Test Customer',
        nationalIdHash: 'd'.repeat(64),
        walletId,
        occurredAt: new Date(),
      },
      prisma,
    );

    const ledgerRepo = new PrismaLedgerRepository(prisma);
    const walletAcc = await ledgerRepo.findWalletAccount(walletId);
    const clearing = await prisma.$transaction((tx) => ledgerRepo.ensureCardClearingAccount(tx));
    const audit = await new PrismaRegistrationAuditRepository(prisma).append({
      actorType: 'CUSTOMER',
      actorId: customerId,
      actorLabel: 'test',
      action: 'TOPUP',
      entityType: 'Wallet',
      entityId: walletId,
      occurredAt: new Date(),
    });
    await prisma.$transaction((tx) =>
      ledgerRepo.postTopUp(
        {
          reference: `seed-${walletId}`,
          amountEgp: initialBalanceEgp,
          actorType: 'CUSTOMER',
          actorId: customerId,
          auditId: audit.auditId,
          occurredAt: new Date(),
          debitLedgerAccountId: clearing.ledgerAccountId,
          creditLedgerAccountId: walletAcc!.ledgerAccountId,
        },
        tx,
      ),
    );
    return { customerId, walletId, ledgerRepo };
  };

  const makeService = (prisma: PrismaService) => {
    const ledgerRepo = new PrismaLedgerRepository(prisma);
    const holdRepo = new PrismaHoldLedgerRepository(
      prisma,
      ledgerRepo,
      new PrismaTopUpRepository(prisma),
      new PrismaRegistrationAuditRepository(prisma),
      new PrismaS2OutboxEventRepository(prisma),
    );
    return new PaymentHoldService(new PrismaRegistrationUnitOfWork(prisma), holdRepo);
  };

  it('Hard Case 4 - concurrent holds on balance covering one allow one and reject one without negative balance', async () => {
    const prisma = new PrismaService(config);
    const { customerId, walletId, ledgerRepo } = await setupWallet(prisma, '100.00');
    const holds = makeService(prisma);

    try {
      const results = await Promise.allSettled([
        holds.placeHold({
          sagaId: randomUUID(),
          step: 'HOLD_FUNDS',
          paymentRef: `PL-CONC-1-${Date.now()}`,
          walletId,
          amountEgp: '80.00',
          actorType: 'CUSTOMER',
          actorId: customerId,
        }),
        holds.placeHold({
          sagaId: randomUUID(),
          step: 'HOLD_FUNDS',
          paymentRef: `PL-CONC-2-${Date.now()}`,
          walletId,
          amountEgp: '80.00',
          actorType: 'CUSTOMER',
          actorId: customerId,
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
        UnprocessableEntityException,
      );

      const balance = await ledgerRepo.getBalances(walletId);
      expect(balance.availableEgp).toBe('20.00');
      expect(balance.heldEgp).toBe('80.00');
    } finally {
      await prisma.$disconnect();
    }
  });

  it('settleHold and releaseHold maintain exact derived balances and projection', async () => {
    const prisma = new PrismaService(config);
    const { customerId, walletId, ledgerRepo } = await setupWallet(prisma, '500.00');
    const holds = makeService(prisma);
    const pay1 = `PL-SETTLE-${Date.now()}`;
    const pay2 = `PL-REL-${Date.now()}`;

    try {
      await holds.placeHold({
        sagaId: randomUUID(),
        step: 'HOLD_FUNDS',
        paymentRef: pay1,
        walletId,
        amountEgp: '102.50',
        actorType: 'CUSTOMER',
        actorId: customerId,
      });
      await holds.settleHold({
        sagaId: randomUUID(),
        step: 'SETTLE_HOLD',
        paymentRef: pay1,
        principalEgp: '100.00',
        feeEgp: '2.50',
        commissionEgp: '1.00',
        actorType: 'AGENT',
        actorId: customerId,
      });

      let bal = await ledgerRepo.getBalances(walletId);
      expect(bal.availableEgp).toBe('397.50');
      expect(bal.heldEgp).toBe('0.00');

      await holds.placeHold({
        sagaId: randomUUID(),
        step: 'HOLD_FUNDS',
        paymentRef: pay2,
        walletId,
        amountEgp: '50.00',
        actorType: 'CUSTOMER',
        actorId: customerId,
      });
      await holds.releaseHold({
        sagaId: randomUUID(),
        step: 'RELEASE_HOLD',
        paymentRef: pay2,
        refundId: randomUUID(),
        reason: 'biller_refused',
        actorType: 'CUSTOMER',
        actorId: customerId,
      });

      bal = await ledgerRepo.getBalances(walletId);
      expect(bal.availableEgp).toBe('397.50');
      expect(bal.heldEgp).toBe('0.00');
    } finally {
      await prisma.$disconnect();
    }
  });
});
