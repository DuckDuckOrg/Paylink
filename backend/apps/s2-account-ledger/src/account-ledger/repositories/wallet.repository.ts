import { Injectable } from '@nestjs/common';
import type { Wallet, Prisma, WalletStatus, WalletType } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** A wallet row plus the owner label the picker shows; never the owner's PII beyond a name. */
export type WalletListRow = Wallet & {
  customer: { fullName: string } | null;
  agent: { businessName: string } | null;
};

/** One keyset page request; the service owns cursor encoding. */
export interface WalletPageQuery {
  customerId?: string;
  agentId?: string;
  walletType?: WalletType;
  status?: WalletStatus;
  after?: { createdAt: Date; walletId: string };
  /** Fetch limit + 1 to learn whether another page exists. */
  take: number;
}

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class WalletRepository {
  abstract save(wallet: Wallet): Promise<Wallet>;
  abstract findById(id: string): Promise<Wallet | null>;
  abstract findByOwner(ownerId: string): Promise<Wallet[]>;
  abstract findMany(args?: Prisma.WalletFindManyArgs): Promise<Wallet[]>;
  abstract findPage(query: WalletPageQuery): Promise<WalletListRow[]>;
  abstract create(data: Prisma.WalletCreateInput): Promise<Wallet>;
}

@Injectable()
export class PrismaWalletRepository extends WalletRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(wallet: Wallet): Promise<Wallet> {
    const { walletId, ...data } = wallet;
    return this.prisma.wallet.upsert({
      where: { walletId },
      update: data,
      create: wallet,
    });
  }

  findById(id: string): Promise<Wallet | null> {
    return this.prisma.wallet.findUnique({ where: { walletId: id } });
  }

  findByOwner(ownerId: string): Promise<Wallet[]> {
    return this.prisma.wallet.findMany({
      where: { OR: [{ customerId: ownerId }, { agentId: ownerId }] },
      orderBy: { createdAt: 'asc' },
    });
  }

  findMany(args?: Prisma.WalletFindManyArgs): Promise<Wallet[]> {
    return this.prisma.wallet.findMany(args);
  }

  findPage(query: WalletPageQuery): Promise<WalletListRow[]> {
    const where: Prisma.WalletWhereInput = {};
    if (query.customerId) where.customerId = query.customerId;
    if (query.agentId) where.agentId = query.agentId;
    if (query.walletType) where.walletType = query.walletType;
    if (query.status) where.accountStatus = query.status;
    if (query.after) {
      const { createdAt, walletId } = query.after;
      where.AND = [
        {
          OR: [{ createdAt: { lt: createdAt } }, { createdAt, walletId: { lt: walletId } }],
        },
      ];
    }

    return this.prisma.wallet.findMany({
      where,
      include: {
        customer: { select: { fullName: true } },
        agent: { select: { businessName: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { walletId: 'desc' }],
      take: query.take,
    }) as Promise<WalletListRow[]>;
  }

  create(data: Prisma.WalletCreateInput): Promise<Wallet> {
    return this.prisma.wallet.create({ data });
  }
}
