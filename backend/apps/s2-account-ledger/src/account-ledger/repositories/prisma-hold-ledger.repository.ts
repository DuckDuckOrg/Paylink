import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LedgerAccount, LedgerAccountType } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  CustomerWalletContext,
  HoldLedgerRepository,
  HoldStatusView,
  PlaceHoldInput,
  PlaceHoldResult,
  ReleaseHoldInput,
  ReleaseHoldResult,
  SettleHoldInput,
  SettleHoldResult,
} from '../ports/hold-ledger.repository';
import { LedgerRepository } from '../ports/ledger.repository';
import { S2OutboxEventRepository } from '../ports/outbox-event.repository';
import { S2AuditRepository } from '../ports/registration-audit.repository';
import { TopUpRepository } from '../ports/top-up.repository';
import { expireStaleBlocks } from './block-state';

@Injectable()
export class PrismaHoldLedgerRepository extends HoldLedgerRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerRepository,
    private readonly topUps: TopUpRepository,
    private readonly audit: S2AuditRepository,
    private readonly outbox: S2OutboxEventRepository,
  ) {
    super();
  }

  private client(tx?: Prisma.TransactionClient): Prisma.TransactionClient {
    return (tx ?? this.prisma) as Prisma.TransactionClient;
  }

  private ensureAccount(
    accountCode: string,
    accountType: LedgerAccountType,
    tx: Prisma.TransactionClient,
  ): Promise<LedgerAccount> {
    return tx.ledgerAccount.upsert({
      where: { accountCode },
      update: {},
      create: {
        ledgerAccountId: randomUUID(),
        accountCode,
        accountType,
        currency: 'EGP',
        accountStatus: 'ACTIVE',
      },
    });
  }

  async findCustomerWalletContext(
    customerId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerWalletContext | null> {
    const work = async (
      client: Prisma.TransactionClient,
    ): Promise<CustomerWalletContext | null> => {
      await expireStaleBlocks(client, 'CUSTOMER', customerId, new Date());
      const customer = await client.customer.findUnique({
        where: { customerId },
        select: {
          customerId: true,
          verificationTier: true,
          accountStatus: true,
        },
      });
      if (!customer) {
        return null;
      }
      const wallet = await client.wallet.findFirst({
        where: { customerId, walletType: 'CUSTOMER_WALLET' },
        orderBy: { createdAt: 'asc' },
      });
      if (!wallet) {
        return null;
      }
      return {
        customerId: customer.customerId,
        walletId: wallet.walletId,
        verificationTier: customer.verificationTier,
        accountStatus: customer.accountStatus,
        walletStatus: wallet.accountStatus,
      };
    };

    return tx ? work(tx) : this.prisma.$transaction(work);
  }

  async getHoldStatus(
    paymentRef: string,
    tx?: Prisma.TransactionClient,
  ): Promise<HoldStatusView | null> {
    const hold = await this.client(tx).fundHold.findUnique({ where: { paymentRef } });
    if (!hold) {
      return null;
    }
    return {
      holdId: hold.holdId,
      paymentRef: hold.paymentRef,
      status: hold.status,
      amountEgp: hold.amountEgp.toFixed(2),
    };
  }

  async placeHold(input: PlaceHoldInput, tx: Prisma.TransactionClient): Promise<PlaceHoldResult> {
    const existing = await tx.fundHold.findUnique({ where: { paymentRef: input.paymentRef } });
    if (existing) {
      return {
        holdId: existing.holdId,
        walletId: existing.walletId,
        ledgerTransactionId: existing.ledgerTransactionId ?? '',
        amountEgp: existing.amountEgp.toFixed(2),
      };
    }

    const locked = await this.topUps.lockWallet(input.walletId, tx);
    if (!locked) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Wallet not found.' });
    }
    if (locked.ownerStatus === 'BLOCKED' || locked.wallet.accountStatus === 'FROZEN') {
      throw new UnprocessableEntityException({
        code: 'ACCOUNT_BLOCKED',
        message: 'Account or wallet is blocked.',
      });
    }
    if (!locked.ledgerAccount || locked.ledgerAccount.accountStatus === 'CLOSED') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'Wallet ledger account is unavailable.',
      });
    }

    const balances = await this.ledger.getBalances(input.walletId, tx);
    const amount = new Prisma.Decimal(input.amountEgp);
    if (new Prisma.Decimal(balances.availableEgp).lessThan(amount)) {
      throw new UnprocessableEntityException({
        code: 'INSUFFICIENT_FUNDS',
        message: 'Available balance is below payment total.',
      });
    }

    const now = new Date();
    const suspense = await this.ensureAccount('SUSPENSE:HOLD:EGP', 'SUSPENSE', tx);
    const audit = await this.audit.append(
      {
        actorType: input.actorType,
        actorId: input.actorId,
        actorLabel: `${input.actorType.toLowerCase()}:${input.actorId}`.slice(0, 80),
        action: 'HOLD_PLACED',
        entityType: 'FundHold',
        entityId: input.paymentRef,
        paymentRef: input.paymentRef,
        reason: input.reason ?? 'payment_hold',
        occurredAt: now,
      },
      tx,
    );

    const transactionId = randomUUID();
    await tx.ledgerTransaction.create({
      data: {
        transactionId,
        reference: `hold:${input.sagaId.slice(0, 8)}:${input.paymentRef}`.slice(0, 60),
        paymentRef: input.paymentRef,
        transactionType: 'HOLD',
        totalEgp: amount,
        actorType: input.actorType,
        actorId: input.actorId,
        auditId: audit.auditId,
        occurredAt: now,
      },
    });

    await tx.ledgerLine.createMany({
      data: [
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: locked.ledgerAccount.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'DEBIT',
          effect: 'HOLD',
          amountEgp: amount,
        },
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: suspense.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'CREDIT',
          effect: 'HOLD',
          amountEgp: amount,
        },
      ],
    });

    const hold = await tx.fundHold.create({
      data: {
        holdId: randomUUID(),
        paymentRef: input.paymentRef,
        walletId: input.walletId,
        ledgerTransactionId: transactionId,
        amountEgp: amount,
        status: 'ACTIVE',
        auditId: audit.auditId,
      },
    });

    const updated = await this.ledger.getBalances(input.walletId, tx);
    await this.topUps.upsertProjection(
      input.walletId,
      {
        availableEgp: new Prisma.Decimal(updated.availableEgp),
        heldEgp: new Prisma.Decimal(updated.heldEgp),
        sourcePosition: updated.sourcePosition,
        rebuiltAt: updated.rebuiltAt,
      },
      tx,
    );

    await this.outbox.append(
      {
        eventType: 'ledger.hold.placed',
        aggregateType: 'FundHold',
        aggregateId: hold.holdId,
        payload: {
          holdId: hold.holdId,
          paymentRef: input.paymentRef,
          walletId: input.walletId,
          amountEgp: amount.toFixed(2),
        },
        occurredAt: now,
      },
      tx,
    );

    return {
      holdId: hold.holdId,
      walletId: hold.walletId,
      ledgerTransactionId: transactionId,
      amountEgp: hold.amountEgp.toFixed(2),
    };
  }

  async settleHold(
    input: SettleHoldInput,
    tx: Prisma.TransactionClient,
  ): Promise<SettleHoldResult> {
    const settled = await tx.settlement.findUnique({ where: { paymentRef: input.paymentRef } });
    if (settled) {
      return {
        settlementId: settled.settlementId,
        ledgerTransactionId: settled.ledgerTransactionId ?? '',
      };
    }

    const hold = await tx.fundHold.findUnique({ where: { paymentRef: input.paymentRef } });
    if (!hold) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Fund hold not found.' });
    }
    const locked = await this.topUps.lockWallet(hold.walletId, tx);
    if (!locked || !locked.ledgerAccount) {
      throw new ConflictException({ code: 'STATE_CONFLICT', message: 'Wallet not found.' });
    }

    const currentHold = await tx.fundHold.findUnique({ where: { holdId: hold.holdId } });
    if (!currentHold || currentHold.status === 'RELEASED') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'Hold is already released and cannot settle.',
      });
    }
    if (currentHold.status === 'SETTLED') {
      const existingSettlement = await tx.settlement.findUnique({
        where: { paymentRef: input.paymentRef },
      });
      return {
        settlementId: existingSettlement?.settlementId ?? '',
        ledgerTransactionId: existingSettlement?.ledgerTransactionId ?? '',
      };
    }

    const now = new Date();
    const principal = new Prisma.Decimal(input.principalEgp);
    const fee = new Prisma.Decimal(input.feeEgp);
    const commission = new Prisma.Decimal(input.commissionEgp);

    const [clearing, feeRevenue, commissionPayable] = await Promise.all([
      this.ensureAccount('CLEARING:BILLER:EGP', 'CLEARING', tx),
      this.ensureAccount('REVENUE:FEE:EGP', 'FEE_REVENUE', tx),
      this.ensureAccount('PAYABLE:AGENT_COMMISSION:EGP', 'COMMISSION_PAYABLE', tx),
    ]);

    const audit = await this.audit.append(
      {
        actorType: input.actorType,
        actorId: input.actorId,
        actorLabel: `${input.actorType.toLowerCase()}:${input.actorId}`.slice(0, 80),
        action: 'HOLD_SETTLED',
        entityType: 'Settlement',
        entityId: input.paymentRef,
        paymentRef: input.paymentRef,
        reason: 'biller_confirmed',
        occurredAt: now,
      },
      tx,
    );

    const transactionId = randomUUID();
    await tx.ledgerTransaction.create({
      data: {
        transactionId,
        reference: `settle:${input.sagaId.slice(0, 8)}:${input.paymentRef}`.slice(0, 60),
        paymentRef: input.paymentRef,
        transactionType: 'SETTLEMENT',
        totalEgp: principal.add(fee),
        actorType: input.actorType,
        actorId: input.actorId,
        auditId: audit.auditId,
        occurredAt: now,
      },
    });

    const lines: Prisma.LedgerLineCreateManyInput[] = [
      {
        lineId: randomUUID(),
        transactionId,
        ledgerAccountId: locked.ledgerAccount.ledgerAccountId,
        paymentRef: input.paymentRef,
        auditId: audit.auditId,
        direction: 'DEBIT',
        effect: 'PRINCIPAL',
        amountEgp: principal,
      },
      {
        lineId: randomUUID(),
        transactionId,
        ledgerAccountId: clearing.ledgerAccountId,
        paymentRef: input.paymentRef,
        auditId: audit.auditId,
        direction: 'CREDIT',
        effect: 'PRINCIPAL',
        amountEgp: principal,
      },
    ];

    if (fee.gt(0)) {
      lines.push(
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: locked.ledgerAccount.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'DEBIT',
          effect: 'FEE',
          amountEgp: fee,
        },
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: feeRevenue.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'CREDIT',
          effect: 'FEE',
          amountEgp: fee,
        },
      );
    }

    if (commission.gt(0)) {
      lines.push(
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: feeRevenue.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'DEBIT',
          effect: 'COMMISSION',
          amountEgp: commission,
        },
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: commissionPayable.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'CREDIT',
          effect: 'COMMISSION',
          amountEgp: commission,
        },
      );
    }

    await tx.ledgerLine.createMany({ data: lines });

    await tx.fundHold.update({
      where: { holdId: currentHold.holdId },
      data: { status: 'SETTLED', resolvedAt: now },
    });

    const settlement = await tx.settlement.create({
      data: {
        settlementId: randomUUID(),
        paymentRef: input.paymentRef,
        holdId: currentHold.holdId,
        ledgerTransactionId: transactionId,
        principalEgp: principal,
        feeEgp: fee,
        auditId: audit.auditId,
        settledAt: now,
      },
    });

    const updated = await this.ledger.getBalances(hold.walletId, tx);
    await this.topUps.upsertProjection(
      hold.walletId,
      {
        availableEgp: new Prisma.Decimal(updated.availableEgp),
        heldEgp: new Prisma.Decimal(updated.heldEgp),
        sourcePosition: updated.sourcePosition,
        rebuiltAt: updated.rebuiltAt,
      },
      tx,
    );

    await this.outbox.append(
      {
        eventType: 'ledger.hold.settled',
        aggregateType: 'Settlement',
        aggregateId: settlement.settlementId,
        payload: {
          settlementId: settlement.settlementId,
          paymentRef: input.paymentRef,
          principalEgp: principal.toFixed(2),
          feeEgp: fee.toFixed(2),
          commissionEgp: commission.toFixed(2),
        },
        occurredAt: now,
      },
      tx,
    );

    return {
      settlementId: settlement.settlementId,
      ledgerTransactionId: transactionId,
    };
  }

  async releaseHold(
    input: ReleaseHoldInput,
    tx: Prisma.TransactionClient,
  ): Promise<ReleaseHoldResult> {
    const existing = await tx.holdRelease.findFirst({ where: { paymentRef: input.paymentRef } });
    if (existing) {
      return {
        releaseId: existing.releaseId,
        ledgerTransactionId: existing.ledgerTransactionId ?? '',
      };
    }

    const hold = await tx.fundHold.findUnique({ where: { paymentRef: input.paymentRef } });
    if (!hold) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Fund hold not found.' });
    }
    const locked = await this.topUps.lockWallet(hold.walletId, tx);
    if (!locked || !locked.ledgerAccount) {
      throw new ConflictException({ code: 'STATE_CONFLICT', message: 'Wallet not found.' });
    }

    const currentHold = await tx.fundHold.findUnique({ where: { holdId: hold.holdId } });
    if (!currentHold || currentHold.status === 'SETTLED') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'Hold is already settled and cannot release.',
      });
    }
    if (currentHold.status === 'RELEASED') {
      const releaseRow = await tx.holdRelease.findUnique({ where: { holdId: hold.holdId } });
      return {
        releaseId: releaseRow?.releaseId ?? '',
        ledgerTransactionId: releaseRow?.ledgerTransactionId ?? '',
      };
    }

    const now = new Date();
    const suspense = await this.ensureAccount('SUSPENSE:HOLD:EGP', 'SUSPENSE', tx);
    const audit = await this.audit.append(
      {
        actorType: input.actorType,
        actorId: input.actorId,
        actorLabel: `${input.actorType.toLowerCase()}:${input.actorId}`.slice(0, 80),
        action: 'HOLD_RELEASED',
        entityType: 'HoldRelease',
        entityId: input.paymentRef,
        paymentRef: input.paymentRef,
        reason: input.reason ?? 'hold_released',
        occurredAt: now,
      },
      tx,
    );

    const transactionId = randomUUID();
    await tx.ledgerTransaction.create({
      data: {
        transactionId,
        reference: `release:${input.sagaId.slice(0, 8)}:${input.paymentRef}`.slice(0, 60),
        paymentRef: input.paymentRef,
        transactionType: 'HOLD_RELEASE',
        totalEgp: currentHold.amountEgp,
        actorType: input.actorType,
        actorId: input.actorId,
        auditId: audit.auditId,
        occurredAt: now,
      },
    });

    await tx.ledgerLine.createMany({
      data: [
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: suspense.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'DEBIT',
          effect: 'HOLD',
          amountEgp: currentHold.amountEgp,
        },
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: locked.ledgerAccount.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'CREDIT',
          effect: 'HOLD',
          amountEgp: currentHold.amountEgp,
        },
      ],
    });

    await tx.fundHold.update({
      where: { holdId: currentHold.holdId },
      data: { status: 'RELEASED', resolvedAt: now },
    });

    const release = await tx.holdRelease.create({
      data: {
        releaseId: randomUUID(),
        holdId: currentHold.holdId,
        refundId: input.refundId,
        paymentRef: input.paymentRef,
        ledgerTransactionId: transactionId,
        amountEgp: currentHold.amountEgp,
        reason: input.reason ?? null,
        auditId: audit.auditId,
        releasedAt: now,
      },
    });

    const updated = await this.ledger.getBalances(hold.walletId, tx);
    await this.topUps.upsertProjection(
      hold.walletId,
      {
        availableEgp: new Prisma.Decimal(updated.availableEgp),
        heldEgp: new Prisma.Decimal(updated.heldEgp),
        sourcePosition: updated.sourcePosition,
        rebuiltAt: updated.rebuiltAt,
      },
      tx,
    );

    await this.outbox.append(
      {
        eventType: 'ledger.hold.released',
        aggregateType: 'HoldRelease',
        aggregateId: release.releaseId,
        payload: {
          releaseId: release.releaseId,
          paymentRef: input.paymentRef,
          amountEgp: currentHold.amountEgp.toFixed(2),
        },
        occurredAt: now,
      },
      tx,
    );

    return {
      releaseId: release.releaseId,
      ledgerTransactionId: transactionId,
    };
  }
}
