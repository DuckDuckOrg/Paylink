import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LedgerAccount, LedgerAccountType } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LedgerRepository } from '../ports/ledger.repository';
import { S2OutboxEventRepository } from '../ports/outbox-event.repository';
import { S2AuditRepository } from '../ports/registration-audit.repository';
import { TopUpRepository } from '../ports/top-up.repository';
import {
  WalletCreditInput,
  WalletCreditRepository,
  WalletCreditResult,
} from '../ports/wallet-credit.repository';

/** Reverses a settlement in the ledger: wallet gets principal+fee back. */
@Injectable()
export class PrismaWalletCreditRepository extends WalletCreditRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerRepository,
    private readonly topUps: TopUpRepository,
    private readonly audit: S2AuditRepository,
    private readonly outbox: S2OutboxEventRepository,
  ) {
    super();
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

  async credit(
    input: WalletCreditInput,
    tx: Prisma.TransactionClient,
  ): Promise<WalletCreditResult> {
    const reference = `credit:${input.idempotencyKey}`.slice(0, 60);
    const existing = await tx.ledgerTransaction.findUnique({ where: { reference } });
    if (existing) {
      return { ledgerTransactionId: existing.transactionId };
    }

    const settlement = await tx.settlement.findUnique({
      where: { paymentRef: input.paymentRef },
    });
    if (!settlement) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Settlement not found.' });
    }
    const hold = await tx.fundHold.findUnique({ where: { paymentRef: input.paymentRef } });
    if (!hold) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Fund hold not found.' });
    }
    const locked = await this.topUps.lockWallet(hold.walletId, tx);
    if (!locked || !locked.ledgerAccount) {
      throw new ConflictException({ code: 'STATE_CONFLICT', message: 'Wallet not found.' });
    }

    const principal = settlement.principalEgp;
    const fee = settlement.feeEgp;
    const commissionSum = await tx.ledgerLine.aggregate({
      where: {
        paymentRef: input.paymentRef,
        effect: 'COMMISSION',
        direction: 'CREDIT',
      },
      _sum: { amountEgp: true },
    });
    const commission = commissionSum._sum.amountEgp ?? new Prisma.Decimal(0);

    const [clearing, feeRevenue, commissionPayable] = await Promise.all([
      this.ensureAccount('CLEARING:BILLER:EGP', 'CLEARING', tx),
      this.ensureAccount('REVENUE:FEE:EGP', 'FEE_REVENUE', tx),
      this.ensureAccount('PAYABLE:AGENT_COMMISSION:EGP', 'COMMISSION_PAYABLE', tx),
    ]);

    const now = new Date();
    const audit = await this.audit.append(
      {
        actorType: input.actorType,
        actorId: input.actorId,
        actorLabel: `${input.actorType.toLowerCase()}:${input.actorId}`.slice(0, 80),
        action: 'WALLET_CREDITED',
        entityType: 'LedgerCredit',
        entityId: input.idempotencyKey,
        paymentRef: input.paymentRef,
        reason: 'approved_credit',
        occurredAt: now,
      },
      tx,
    );

    const transactionId = randomUUID();
    await tx.ledgerTransaction.create({
      data: {
        transactionId,
        reference,
        transactionType: 'REFUND',
        paymentRef: input.paymentRef,
        totalEgp: principal.add(fee),
        reversalOfId: settlement.ledgerTransactionId ?? undefined,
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
        direction: 'CREDIT',
        effect: 'PRINCIPAL',
        amountEgp: principal,
      },
      {
        lineId: randomUUID(),
        transactionId,
        ledgerAccountId: clearing.ledgerAccountId,
        paymentRef: input.paymentRef,
        auditId: audit.auditId,
        direction: 'DEBIT',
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
          direction: 'CREDIT',
          effect: 'FEE',
          amountEgp: fee,
        },
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: feeRevenue.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'DEBIT',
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
          ledgerAccountId: commissionPayable.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'DEBIT',
          effect: 'COMMISSION',
          amountEgp: commission,
        },
        {
          lineId: randomUUID(),
          transactionId,
          ledgerAccountId: feeRevenue.ledgerAccountId,
          paymentRef: input.paymentRef,
          auditId: audit.auditId,
          direction: 'CREDIT',
          effect: 'COMMISSION',
          amountEgp: commission,
        },
      );
    }

    await tx.ledgerLine.createMany({ data: lines });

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
        eventType: 'ledger.wallet.credited',
        aggregateType: 'LedgerCredit',
        aggregateId: input.idempotencyKey,
        payload: {
          creditKey: input.idempotencyKey,
          paymentRef: input.paymentRef,
          ledgerTransactionId: transactionId,
          principalEgp: principal.toFixed(2),
          feeEgp: fee.toFixed(2),
          commissionEgp: commission.toFixed(2),
        },
        occurredAt: now,
      },
      tx,
    );

    return { ledgerTransactionId: transactionId };
  }
}
