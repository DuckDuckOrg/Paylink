import { Injectable } from '@nestjs/common';
import type { SettlementRecord, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class SettlementRecordRepository {
  abstract findById(id: string): Promise<SettlementRecord | null>;
  abstract findMany(args?: Prisma.SettlementRecordFindManyArgs): Promise<SettlementRecord[]>;
  abstract create(data: Prisma.SettlementRecordCreateInput): Promise<SettlementRecord>;
}

@Injectable()
export class PrismaSettlementRecordRepository extends SettlementRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<SettlementRecord | null> {
    return this.prisma.settlementRecord.findUnique({ where: { settlementRecordId: id } });
  }
  findMany(args?: Prisma.SettlementRecordFindManyArgs): Promise<SettlementRecord[]> {
    return this.prisma.settlementRecord.findMany(args);
  }

  create(data: Prisma.SettlementRecordCreateInput): Promise<SettlementRecord> {
    return this.prisma.settlementRecord.create({ data });
  }
}
