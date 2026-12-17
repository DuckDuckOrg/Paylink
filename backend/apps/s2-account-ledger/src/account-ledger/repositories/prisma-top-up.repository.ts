import { Injectable } from '@nestjs/common';
import type { Prisma, TopUp, Wallet, WalletBalanceProjection } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { expireStaleBlocks } from './block-state';
import {
  CreateTopUpInput,
  LockedAgentFloat,
  LockedWallet,
  ProjectionValues,
  TopUpRepository,
} from '../ports/top-up.repository';

@Injectable()
export class PrismaTopUpRepository extends TopUpRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  private client(tx?: Prisma.TransactionClient): Prisma.TransactionClient {
    return (tx ?? this.prisma) as Prisma.TransactionClient;
  }

  /**
   * Account status is a projection of block state. Expiry lives in one place
   * (`block-state.ts`) so an expired block cannot keep the owner BLOCKED.
   */
  private async resolveOwnerStatus(
    client: Prisma.TransactionClient,
    wallet: Wallet,
  ): Promise<'ACTIVE' | 'BLOCKED'> {
    const now = new Date();
    if (wallet.customerId) {
      await expireStaleBlocks(client, 'CUSTOMER', wallet.customerId, now);
      const owner = await client.customer.findUnique({
        where: { customerId: wallet.customerId },
        select: { accountStatus: true },
      });
      return owner?.accountStatus ?? 'BLOCKED';
    }
    if (wallet.agentId) {
      await expireStaleBlocks(client, 'AGENT', wallet.agentId, now);
      const owner = await client.agent.findUnique({
        where: { agentId: wallet.agentId },
        select: { accountStatus: true },
      });
      return owner?.accountStatus ?? 'BLOCKED';
    }
    return 'ACTIVE';
  }

  private async decorate(client: Prisma.TransactionClient, wallet: Wallet): Promise<LockedWallet> {
    const ownerStatus = await this.resolveOwnerStatus(client, wallet);

    const [ledgerAccount, projection] = await Promise.all([
      client.ledgerAccount.findUnique({ where: { walletId: wallet.walletId } }),
      client.walletBalanceProjection.findUnique({ where: { walletId: wallet.walletId } }),
    ]);
    return { wallet, ownerStatus, ledgerAccount, projection };
  }

  findWallet(walletId: string, tx?: Prisma.TransactionClient): Promise<LockedWallet | null> {
    const work = async (client: Prisma.TransactionClient) => {
      const wallet = await client.wallet.findUnique({ where: { walletId } });
      return wallet ? this.decorate(client, wallet) : null;
    };
    // Expiry writes an audit row, so it needs a transaction even on a read path.
    return tx ? work(tx) : this.prisma.$transaction(work);
  }

  async lockWallet(walletId: string, tx: Prisma.TransactionClient): Promise<LockedWallet | null> {
    const rows = await tx.$queryRaw<Array<{ wallet_id: string }>>`
      SELECT "wallet_id" FROM "s2_account"."wallet"
      WHERE "wallet_id" = ${walletId}::uuid FOR UPDATE
    `;
    if (!rows[0]) return null;
    const wallet = await tx.wallet.findUnique({ where: { walletId } });
    return wallet ? this.decorate(tx, wallet) : null;
  }

  async lockAgentFloat(
    agentId: string,
    tx: Prisma.TransactionClient,
  ): Promise<LockedAgentFloat | null> {
    const agents = await tx.$queryRaw<Array<{ agent_id: string }>>`
      SELECT "agent_id" FROM "s2_account"."agent"
      WHERE "agent_id" = ${agentId}::uuid FOR UPDATE
    `;
    if (!agents[0]) return null;
    const agent = await tx.agent.findUnique({ where: { agentId } });
    if (!agent) return null;

    const float = await tx.wallet.findFirst({
      where: { agentId, walletType: 'AGENT_FLOAT' },
      orderBy: { createdAt: 'asc' },
    });
    if (!float) return null;

    await tx.$queryRaw`
      SELECT "wallet_id" FROM "s2_account"."wallet"
      WHERE "wallet_id" = ${float.walletId}::uuid FOR UPDATE
    `;
    const [ledgerAccount, projection] = await Promise.all([
      tx.ledgerAccount.findUnique({ where: { walletId: float.walletId } }),
      tx.walletBalanceProjection.findUnique({ where: { walletId: float.walletId } }),
    ]);
    return { agent, wallet: float, ledgerAccount, projection };
  }

  upsertProjection(
    walletId: string,
    values: ProjectionValues,
    tx: Prisma.TransactionClient,
  ): Promise<WalletBalanceProjection> {
    return tx.walletBalanceProjection.upsert({
      where: { walletId },
      update: values,
      create: { walletId, ...values },
    });
  }

  createTopUp(input: CreateTopUpInput, tx: Prisma.TransactionClient): Promise<TopUp> {
    return tx.topUp.create({
      data: {
        topUpId: input.topUpId,
        walletId: input.walletId,
        source: input.source,
        amountEgp: input.amountEgp,
        ledgerTransactionId: input.ledgerTransactionId,
        createdAt: input.createdAt,
      },
    });
  }

  findTopUpByLedgerTransaction(
    ledgerTransactionId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<TopUp | null> {
    return this.client(tx).topUp.findUnique({ where: { ledgerTransactionId } });
  }

  async frozenNoticeExists(idempotencyId: string, tx: Prisma.TransactionClient): Promise<boolean> {
    const [audit, event] = await Promise.all([
      tx.auditRecord.findFirst({
        where: {
          action: 'WALLET_TOPUP_AUTHORIZED_NOT_CREDITED',
          reason: { contains: idempotencyId },
        },
        select: { auditId: true },
      }),
      tx.outboxEvent.findFirst({
        where: {
          eventType: 'WalletTopUpAuthorizedNotCredited',
          aggregateType: 'WalletTopUp',
          aggregateId: idempotencyId,
        },
        select: { eventId: true },
      }),
    ]);
    return audit !== null && event !== null;
  }
}
