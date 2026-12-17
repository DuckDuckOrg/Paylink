import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LedgerAccount, LedgerTransactionType } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  DerivedBalance,
  LedgerRepository,
  PostTopUpInput,
  PostedTopUp,
  WalletLinePage,
  WalletLinesQuery,
} from '../ports/ledger.repository';

@Injectable()
export class PrismaLedgerRepository extends LedgerRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  private client(tx?: Prisma.TransactionClient): Prisma.TransactionClient {
    return (tx ?? this.prisma) as Prisma.TransactionClient;
  }

  findWalletAccount(
    walletId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<LedgerAccount | null> {
    return this.client(tx).ledgerAccount.findUnique({ where: { walletId } });
  }

  ensureCardClearingAccount(tx: Prisma.TransactionClient): Promise<LedgerAccount> {
    return tx.ledgerAccount.upsert({
      where: { accountCode: 'CLEARING:CARD:EGP' },
      update: {},
      create: {
        ledgerAccountId: randomUUID(),
        accountCode: 'CLEARING:CARD:EGP',
        accountType: 'CLEARING',
        currency: 'EGP',
        accountStatus: 'ACTIVE',
      },
    });
  }

  async postTopUp(input: PostTopUpInput, tx: Prisma.TransactionClient): Promise<PostedTopUp> {
    const amount = new Prisma.Decimal(input.amountEgp);
    const transactionId = randomUUID();

    await tx.ledgerTransaction.create({
      data: {
        transactionId,
        reference: input.reference,
        transactionType: 'TOPUP',
        totalEgp: amount,
        actorType: input.actorType,
        actorId: input.actorId,
        auditId: input.auditId,
        occurredAt: input.occurredAt,
      },
    });

    const debit = await tx.ledgerLine.create({
      data: {
        lineId: randomUUID(),
        transactionId,
        ledgerAccountId: input.debitLedgerAccountId,
        auditId: input.auditId,
        direction: 'DEBIT',
        effect: 'PRINCIPAL',
        amountEgp: amount,
      },
    });
    const credit = await tx.ledgerLine.create({
      data: {
        lineId: randomUUID(),
        transactionId,
        ledgerAccountId: input.creditLedgerAccountId,
        auditId: input.auditId,
        direction: 'CREDIT',
        effect: 'PRINCIPAL',
        amountEgp: amount,
      },
    });

    return {
      transactionId,
      debitLineId: debit.lineId,
      debitSequenceNo: debit.sequenceNo,
      creditLineId: credit.lineId,
      creditSequenceNo: credit.sequenceNo,
    };
  }

  async getBalances(walletId: string, tx?: Prisma.TransactionClient): Promise<DerivedBalance> {
    const client = this.client(tx);
    const account = await client.ledgerAccount.findUnique({ where: { walletId } });
    const rebuiltAt = new Date();
    if (!account) {
      return {
        availableEgp: '0.00',
        heldEgp: '0.00',
        sourcePosition: 0n,
        rebuiltAt,
      };
    }

    const lines = await client.ledgerLine.findMany({
      where: { ledgerAccountId: account.ledgerAccountId },
      select: { direction: true, effect: true, amountEgp: true, sequenceNo: true },
    });

    // HOLD lines are represented by the active hold rows below; every other
    // effect (principal, fee, commission) moves the available balance.
    let available = new Prisma.Decimal(0);
    let sourcePosition = 0n;
    for (const line of lines) {
      if (line.sequenceNo > sourcePosition) sourcePosition = line.sequenceNo;
      if (line.effect === 'HOLD') continue;
      available =
        line.direction === 'CREDIT' ? available.add(line.amountEgp) : available.sub(line.amountEgp);
    }

    const holds = await client.fundHold.findMany({
      where: { walletId, status: 'ACTIVE' },
      select: { amountEgp: true },
    });
    const held = holds.reduce((total, hold) => total.add(hold.amountEgp), new Prisma.Decimal(0));
    available = available.sub(held);

    return {
      availableEgp: available.toFixed(2),
      heldEgp: held.toFixed(2),
      sourcePosition,
      rebuiltAt,
    };
  }

  async listWalletLines(query: WalletLinesQuery): Promise<WalletLinePage> {
    const account = await this.prisma.ledgerAccount.findUnique({
      where: { walletId: query.walletId },
    });
    if (!account) return { items: [], nextCursor: null };

    const transactionFilter: Prisma.LedgerTransactionWhereInput = {
      ...(query.from || query.to
        ? {
            occurredAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {}),
            },
          }
        : {}),
      ...(query.type ? { transactionType: query.type as LedgerTransactionType } : {}),
    };

    const cursorFilter: Prisma.LedgerLineWhereInput = query.cursor
      ? {
          OR: [
            { transaction: { occurredAt: { lt: query.cursor.occurredAt } } },
            {
              transaction: { occurredAt: query.cursor.occurredAt },
              lineId: { lt: query.cursor.lineId },
            },
          ],
        }
      : {};

    const rows = await this.prisma.ledgerLine.findMany({
      where: {
        ledgerAccountId: account.ledgerAccountId,
        transaction: transactionFilter,
        ...cursorFilter,
      },
      include: {
        transaction: {
          select: { transactionType: true, paymentRef: true, occurredAt: true },
        },
      },
      orderBy: [{ transaction: { occurredAt: 'desc' } }, { lineId: 'desc' }],
      take: query.limit + 1,
    });

    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((line) => ({
        ledgerLineId: line.lineId,
        transactionType: line.transaction.transactionType,
        direction: line.direction,
        effect: line.effect,
        amountEgp: line.amountEgp.toFixed(2),
        paymentRef: line.transaction.paymentRef,
        occurredAt: line.transaction.occurredAt,
      })),
      nextCursor:
        rows.length > query.limit && last
          ? { occurredAt: last.transaction.occurredAt, lineId: last.lineId }
          : null,
    };
  }
}
