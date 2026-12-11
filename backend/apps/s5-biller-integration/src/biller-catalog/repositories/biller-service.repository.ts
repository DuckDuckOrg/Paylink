import { Injectable } from '@nestjs/common';
import type { BillerService, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BillerServiceRepository {
  abstract findById(id: string): Promise<BillerService | null>;
  abstract findMany(args?: Prisma.BillerServiceFindManyArgs): Promise<BillerService[]>;
  abstract create(data: Prisma.BillerServiceCreateInput): Promise<BillerService>;
}

@Injectable()
export class PrismaBillerServiceRepository extends BillerServiceRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<BillerService | null> {
    return this.prisma.billerService.findUnique({ where: { serviceId: id } });
  }
  findMany(args?: Prisma.BillerServiceFindManyArgs): Promise<BillerService[]> {
    return this.prisma.billerService.findMany(args);
  }

  create(data: Prisma.BillerServiceCreateInput): Promise<BillerService> {
    return this.prisma.billerService.create({ data });
  }
}
