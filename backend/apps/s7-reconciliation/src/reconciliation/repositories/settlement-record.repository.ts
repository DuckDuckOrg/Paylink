import { Injectable } from '@nestjs/common';
import type { SettlementRecord, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class SettlementRecordRepository {
  abstract save(record: SettlementRecord): Promise<SettlementRecord>;
  abstract findById(id: string): Promise<SettlementRecord | null>;
  abstract findByBillerAndDate(
    billerId: string,
    businessDate: Date,
  ): Promise<SettlementRecord | null>;
  abstract findByFile(
    billerId: string,
    businessDate: Date,
    fileName: string,
  ): Promise<SettlementRecord | null>;
  abstract findPendingForDate(businessDate: Date): Promise<SettlementRecord[]>;
  abstract findMany(args?: Prisma.SettlementRecordFindManyArgs): Promise<SettlementRecord[]>;
  abstract create(data: Prisma.SettlementRecordCreateInput): Promise<SettlementRecord>;
}

@Injectable()
export class PrismaSettlementRecordRepository extends SettlementRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(record: SettlementRecord): Promise<SettlementRecord> {
    const { settlementRecordId, ...data } = record;
    return this.prisma.settlementRecord.upsert({
      where: { settlementRecordId },
      update: data,
      create: record,
    });
  }

  findById(id: string): Promise<SettlementRecord | null> {
    return this.prisma.settlementRecord.findUnique({ where: { settlementRecordId: id } });
  }

  findByBillerAndDate(billerId: string, businessDate: Date): Promise<SettlementRecord | null> {
    return this.prisma.settlementRecord.findFirst({
      where: { billerId, businessDate },
      orderBy: { importedAt: 'desc' },
    });
  }
  findByFile(
    billerId: string,
    businessDate: Date,
    fileName: string,
  ): Promise<SettlementRecord | null> {
    return this.prisma.settlementRecord.findUnique({
      where: { billerId_businessDate_fileName: { billerId, businessDate, fileName } },
    });
  }

  findPendingForDate(businessDate: Date): Promise<SettlementRecord[]> {
    return this.prisma.settlementRecord.findMany({
      where: {
        businessDate,
        reconciliationRun: null,
        status: { in: ['IMPORTED', 'PROCESSED'] },
      },
      orderBy: { importedAt: 'asc' },
    });
  }

  findMany(args?: Prisma.SettlementRecordFindManyArgs): Promise<SettlementRecord[]> {
    return this.prisma.settlementRecord.findMany(args);
  }

  create(data: Prisma.SettlementRecordCreateInput): Promise<SettlementRecord> {
    return this.prisma.settlementRecord.create({ data });
  }
}
