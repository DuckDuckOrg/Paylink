import { Injectable } from '@nestjs/common';
import type { Biller, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BillerRepository {
  abstract save(biller: Biller): Promise<Biller>;
  abstract findById(id: string): Promise<Biller | null>;
  abstract findByCode(code: string): Promise<Biller | null>;
  abstract findAll(): Promise<Biller[]>;
  abstract findMany(args?: Prisma.BillerFindManyArgs): Promise<Biller[]>;
  abstract create(data: Prisma.BillerCreateInput): Promise<Biller>;
}

@Injectable()
export class PrismaBillerRepository extends BillerRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(biller: Biller): Promise<Biller> {
    const { billerId, ...data } = biller;
    return this.prisma.biller.upsert({
      where: { billerId },
      update: data,
      create: biller,
    });
  }

  findById(id: string): Promise<Biller | null> {
    return this.prisma.biller.findUnique({ where: { billerId: id } });
  }

  findByCode(code: string): Promise<Biller | null> {
    return this.prisma.biller.findUnique({ where: { code } });
  }

  findAll(): Promise<Biller[]> {
    return this.prisma.biller.findMany({
      where: { enabled: true },
      orderBy: { code: 'asc' },
    });
  }
  findMany(args?: Prisma.BillerFindManyArgs): Promise<Biller[]> {
    return this.prisma.biller.findMany(args);
  }

  create(data: Prisma.BillerCreateInput): Promise<Biller> {
    return this.prisma.biller.create({ data });
  }
}
