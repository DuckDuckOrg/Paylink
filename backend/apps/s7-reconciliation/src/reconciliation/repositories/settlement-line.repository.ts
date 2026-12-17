import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import { PrismaService } from '../../database/prisma.service';
import type { SettlementLine, SettlementOutcome } from '../domain/settlement';

/** A persisted settlement line, already mapped out of Prisma. */
export interface StoredSettlementLine {
  settlementLineId: string;
  lineNo: number;
  paymentRef: string | null;
  billerReference: string | null;
  amountEgp: Money;
  status: string;
  outcome: SettlementOutcome;
}

export abstract class SettlementLineRepository {
  abstract saveMany(settlementRecordId: string, lines: SettlementLine[]): Promise<number>;
  abstract findByRecord(settlementRecordId: string): Promise<StoredSettlementLine[]>;
  abstract countByRecord(settlementRecordId: string): Promise<number>;
}

@Injectable()
export class PrismaSettlementLineRepository extends SettlementLineRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async saveMany(settlementRecordId: string, lines: SettlementLine[]): Promise<number> {
    if (lines.length === 0) {
      return 0;
    }
    const result = await this.prisma.settlementLine.createMany({
      data: lines.map((line) => ({
        settlementRecordId,
        lineNo: line.lineNo,
        paymentRef: line.paymentRef,
        billerReference: line.billerReference ?? null,
        amountEgp: line.amountEgp.amount,
        status: line.status,
        outcome: line.outcome,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  async findByRecord(settlementRecordId: string): Promise<StoredSettlementLine[]> {
    const rows = await this.prisma.settlementLine.findMany({
      where: { settlementRecordId },
      orderBy: { lineNo: 'asc' },
    });
    return rows.map((row) => ({
      settlementLineId: row.settlementLineId,
      lineNo: row.lineNo,
      paymentRef: row.paymentRef,
      billerReference: row.billerReference,
      amountEgp: Money.from(row.amountEgp.toFixed(2)),
      status: row.status,
      outcome: row.outcome,
    }));
  }

  countByRecord(settlementRecordId: string): Promise<number> {
    return this.prisma.settlementLine.count({ where: { settlementRecordId } });
  }
}
