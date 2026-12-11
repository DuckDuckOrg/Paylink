import { Injectable } from '@nestjs/common';
import type { Biller, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BillerRepository {
  abstract findById(id: string): Promise<Biller | null>;
  abstract findByCode(code: string): Promise<Biller | null>;
  abstract findMany(args?: Prisma.BillerFindManyArgs): Promise<Biller[]>;
  abstract create(data: Prisma.BillerCreateInput): Promise<Biller>;
}

@Injectable()
export class PrismaBillerRepository extends BillerRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<Biller | null> {
    return this.prisma.biller.findUnique({ where: { billerId: id } });
  }

  findByCode(code: string): Promise<Biller | null> {
    return this.prisma.biller.findUnique({ where: { code } });
  }
  findMany(args?: Prisma.BillerFindManyArgs): Promise<Biller[]> {
    return this.prisma.biller.findMany(args);
  }

  create(data: Prisma.BillerCreateInput): Promise<Biller> {
    return this.prisma.biller.create({ data });
  }
}
