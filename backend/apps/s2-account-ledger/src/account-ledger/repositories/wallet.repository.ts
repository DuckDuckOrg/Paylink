import { Injectable } from '@nestjs/common';
import type { Wallet, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class WalletRepository {
  abstract findById(id: string): Promise<Wallet | null>;
  abstract findMany(args?: Prisma.WalletFindManyArgs): Promise<Wallet[]>;
  abstract create(data: Prisma.WalletCreateInput): Promise<Wallet>;
}

@Injectable()
export class PrismaWalletRepository extends WalletRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<Wallet | null> {
    return this.prisma.wallet.findUnique({ where: { walletId: id } });
  }
  findMany(args?: Prisma.WalletFindManyArgs): Promise<Wallet[]> {
    return this.prisma.wallet.findMany(args);
  }

  create(data: Prisma.WalletCreateInput): Promise<Wallet> {
    return this.prisma.wallet.create({ data });
  }
}
