import { Injectable } from '@nestjs/common';
import type { WalletBalanceProjection, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class WalletBalanceProjectionRepository {
  abstract save(projection: WalletBalanceProjection): Promise<void>;
  abstract findByWallet(walletId: string): Promise<WalletBalanceProjection | null>;
  abstract findById(id: string): Promise<WalletBalanceProjection | null>;
  abstract findMany(
    args?: Prisma.WalletBalanceProjectionFindManyArgs,
  ): Promise<WalletBalanceProjection[]>;
  abstract create(
    data: Prisma.WalletBalanceProjectionCreateInput,
  ): Promise<WalletBalanceProjection>;
}

@Injectable()
export class PrismaWalletBalanceProjectionRepository extends WalletBalanceProjectionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async save(projection: WalletBalanceProjection): Promise<void> {
    const { walletId, ...data } = projection;
    await this.prisma.walletBalanceProjection.upsert({
      where: { walletId },
      update: data,
      create: projection,
    });
  }

  findByWallet(walletId: string): Promise<WalletBalanceProjection | null> {
    return this.prisma.walletBalanceProjection.findUnique({ where: { walletId } });
  }

  findById(id: string): Promise<WalletBalanceProjection | null> {
    return this.prisma.walletBalanceProjection.findUnique({ where: { walletId: id } });
  }
  findMany(args?: Prisma.WalletBalanceProjectionFindManyArgs): Promise<WalletBalanceProjection[]> {
    return this.prisma.walletBalanceProjection.findMany(args);
  }

  create(data: Prisma.WalletBalanceProjectionCreateInput): Promise<WalletBalanceProjection> {
    return this.prisma.walletBalanceProjection.create({ data });
  }
}
