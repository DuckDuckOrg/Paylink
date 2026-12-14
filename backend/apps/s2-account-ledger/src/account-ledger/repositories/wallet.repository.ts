import { Injectable } from '@nestjs/common';
import type { Wallet, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class WalletRepository {
  abstract save(wallet: Wallet): Promise<Wallet>;
  abstract findById(id: string): Promise<Wallet | null>;
  abstract findByOwner(ownerId: string): Promise<Wallet[]>;
  abstract findMany(args?: Prisma.WalletFindManyArgs): Promise<Wallet[]>;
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

  create(data: Prisma.WalletCreateInput): Promise<Wallet> {
    return this.prisma.wallet.create({ data });
  }
}
