import { Injectable } from '@nestjs/common';
import type { BillerService, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BillerServiceRepository {
  abstract save(service: BillerService): Promise<BillerService>;
  abstract findById(id: string): Promise<BillerService | null>;
  abstract findByBiller(billerId: string): Promise<BillerService[]>;
  abstract findOwned(billerId: string, serviceId: string): Promise<BillerService | null>;
  abstract findMany(args?: Prisma.BillerServiceFindManyArgs): Promise<BillerService[]>;
  abstract create(data: Prisma.BillerServiceCreateInput): Promise<BillerService>;
}

@Injectable()
export class PrismaBillerServiceRepository extends BillerServiceRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(service: BillerService): Promise<BillerService> {
    const { serviceId, ...data } = service;
    return this.prisma.billerService.upsert({
      where: { serviceId },
      update: data,
      create: service,
    });
  }

  findById(id: string): Promise<BillerService | null> {
    return this.prisma.billerService.findUnique({ where: { serviceId: id } });
  }

  findByBiller(billerId: string): Promise<BillerService[]> {
    return this.prisma.billerService.findMany({
      where: { billerId },
      orderBy: { code: 'asc' },
    });
  }

  findOwned(billerId: string, serviceId: string): Promise<BillerService | null> {
    return this.prisma.billerService.findFirst({ where: { billerId, serviceId } });
  }

  findMany(args?: Prisma.BillerServiceFindManyArgs): Promise<BillerService[]> {
    return this.prisma.billerService.findMany(args);
  }

  create(data: Prisma.BillerServiceCreateInput): Promise<BillerService> {
    return this.prisma.billerService.create({ data });
  }
}
