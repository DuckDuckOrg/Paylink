import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaHoldLedgerRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-hold-ledger.repository';
import { PrismaWalletCreditRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-wallet-credit.repository';
import { PrismaLedgerRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-ledger.repository';
import { PrismaS2OutboxEventRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-outbox-event.repository';
import { PrismaRegistrationAuditRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-audit.repository';
import { PrismaRegistrationDataRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-data.repository';
import { PrismaRegistrationUnitOfWork } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-unit-of-work';
import { PrismaTopUpRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-top-up.repository';
import { PaymentHoldService } from '../../apps/s2-account-ledger/src/account-ledger/payment-hold.service';
import { RefundService } from '../../apps/s2-account-ledger/src/account-ledger/refund-service.service';

const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);
const config = { get: () => url } as unknown as ConfigService;
const SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000000';

describeDb('S2 refund credit on Postgres', () => {
  const setupWallet = async (prisma: PrismaService, initialBalanceEgp: string) => {
    const customerId = randomUUID();
    const walletId = randomUUID();
    const phone = `015${Date.now().toString().slice(-8)}`;
    await new PrismaRegistrationDataRepository(prisma).createRegistration(
      {
        actorId: customerId,
        phone,
        fullName: 'Refund Test Customer',
        nationalIdHash: 'e'.repeat(64),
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

  const makeHoldService = (prisma: PrismaService) => {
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

  const makeRefundService = (prisma: PrismaService) => {
    const refundRepo = new PrismaWalletCreditRepository(
      prisma,
      new PrismaLedgerRepository(prisma),
      new PrismaTopUpRepository(prisma),
      new PrismaRegistrationAuditRepository(prisma),
      new PrismaS2OutboxEventRepository(prisma),
    );
    return new RefundService(new PrismaRegistrationUnitOfWork(prisma), refundRepo);
  };

  it('credits the wallet once for a settled payment and is idempotent by refundRequestId', async () => {
    const prisma = new PrismaService(config);
    const { customerId, walletId, ledgerRepo } = await setupWallet(prisma, '500.00');
    const holds = makeHoldService(prisma);
    const refunds = makeRefundService(prisma);
    const paymentRef = `PL-REFUND-${Date.now()}`;
    const refundRequestId = randomUUID();

    try {
      await holds.placeHold({
        sagaId: randomUUID(),
        step: 'HOLD_FUNDS',
        paymentRef,
        walletId,
        amountEgp: '102.50',
        actorType: 'CUSTOMER',
        actorId: customerId,
      });
      await holds.settleHold({
        sagaId: randomUUID(),
        step: 'SETTLE_HOLD',
        paymentRef,
        principalEgp: '100.00',
        feeEgp: '2.50',
        commissionEgp: '1.00',
        actorType: 'AGENT',
        actorId: customerId,
      });

      let balance = await ledgerRepo.getBalances(walletId);
      expect(balance.availableEgp).toBe('397.50');

      const input = {
        idempotencyKey: refundRequestId,
        paymentRef,
        actorType: 'SYSTEM' as const,
        actorId: SYSTEM_ACTOR_ID,
      };
      const first = await refunds.credit(input);
      const second = await refunds.credit(input);

      expect(second.ledgerTransactionId).toBe(first.ledgerTransactionId);
      balance = await ledgerRepo.getBalances(walletId);
      expect(balance.availableEgp).toBe('500.00');

      await expect(
        prisma.ledgerTransaction.count({ where: { reference: `credit:${refundRequestId}` } }),
      ).resolves.toBe(1);
      await expect(
        prisma.auditRecord.count({
          where: { action: 'WALLET_CREDITED', entityId: refundRequestId },
        }),
      ).resolves.toBe(1);
    } finally {
      await prisma.$disconnect();
    }
  });
});
