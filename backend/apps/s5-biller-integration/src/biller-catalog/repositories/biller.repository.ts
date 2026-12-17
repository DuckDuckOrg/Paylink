import { Injectable } from '@nestjs/common';
import type { Biller, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export type BillerWithCatalog = Biller & {
  services: Array<{
    serviceId: string;
    billerId: string;
    code: string;
    name: string;
    enabled: boolean;
    inputFields: Array<{
      fieldId: string;
      serviceId: string;
      fieldName: string;
      dataType: string;
      required: boolean;
      validationRegex: string | null;
      displayOrder: number;
    }>;
  }>;
};

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BillerRepository {
  abstract save(biller: Biller): Promise<Biller>;
  abstract findById(id: string): Promise<Biller | null>;
  abstract findByCode(code: string): Promise<Biller | null>;
  abstract findAll(): Promise<Biller[]>;
  abstract findMany(args?: Prisma.BillerFindManyArgs): Promise<Biller[]>;
  abstract create(data: Prisma.BillerCreateInput): Promise<Biller>;
  abstract listCatalog(params: {
    includeDisabled: boolean;
    limit: number;
    cursor?: string;
  }): Promise<BillerWithCatalog[]>;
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

  listCatalog(params: { includeDisabled: boolean; limit: number; cursor?: string }) {
    return this.prisma.biller.findMany({
      where: params.includeDisabled ? undefined : { enabled: true },
      orderBy: { billerId: 'asc' },
      take: params.limit + 1,
      ...(params.cursor ? { cursor: { billerId: params.cursor }, skip: 1 } : {}),
      include: {
        services: {
          orderBy: { code: 'asc' },
          include: { inputFields: { orderBy: { displayOrder: 'asc' } } },
        },
      },
    }) as Promise<BillerWithCatalog[]>;
  }
}
