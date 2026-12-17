import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Money } from '@paylink/platform';
import type { SettlementRecord } from '@prisma/client';
import { SettlementRecordRepository } from '../repositories/settlement-record.repository';
import {
  SettlementLineRepository,
  type StoredSettlementLine,
} from '../repositories/settlement-line.repository';
import { SettlementParserRegistry } from '../settlement-parser-registry.service';
import type { SettlementFile, SettlementLine } from '../domain/settlement';

export interface SettlementImportResult {
  record: SettlementRecord;
  lines: StoredSettlementLine[];
  created: boolean;
}

/**
 * Imports one settlement file idempotently. The record is committed as
 * IMPORTED before the lines, then flipped to PROCESSED. A crash between the
 * steps leaves an IMPORTED record that the next import resumes from; the
 * unique (biller, date, file) key prevents a second record.
 */
@Injectable()
export class SettlementFileImporter {
  constructor(
    private readonly records: SettlementRecordRepository,
    private readonly lines: SettlementLineRepository,
    private readonly parsers: SettlementParserRegistry,
  ) {}

  async importFile(file: SettlementFile): Promise<SettlementImportResult> {
    const checksum = createHash('sha256').update(file.content, 'utf8').digest('hex');
    if (file.checksum && file.checksum.toLowerCase() !== checksum) {
      throw new BadRequestException('Settlement file checksum does not match its content');
    }

    const existing = await this.records.findByFile(file.billerId, file.businessDate, file.fileName);
    if (existing) {
      return this.resume(existing, file, checksum);
    }

    const parsed = await this.parsers.for(file.billerCode).parse(file);
    const total = parsed.reduce((sum, line) => sum.add(line.amountEgp), Money.zero);

    let record: SettlementRecord;
    try {
      record = await this.records.create({
        billerId: file.billerId,
        fileName: file.fileName,
        businessDate: file.businessDate,
        checksum,
        totalEgp: total.amount,
        status: 'IMPORTED',
      });
    } catch (error) {
      // A concurrent import won the unique key; resume from its record.
      const concurrent = await this.records.findByFile(
        file.billerId,
        file.businessDate,
        file.fileName,
      );
      if (concurrent) {
        return this.resume(concurrent, file, checksum);
      }
      throw error;
    }

    return this.finish(record, parsed, true);
  }

  private async resume(
    record: SettlementRecord,
    file: SettlementFile,
    checksum: string,
  ): Promise<SettlementImportResult> {
    if (record.checksum !== checksum) {
      throw new ConflictException('Settlement file name reused with different content');
    }
    if (record.status === 'REJECTED') {
      throw new ConflictException('Settlement record was rejected');
    }
    const stored = await this.lines.findByRecord(record.settlementRecordId);
    if (stored.length > 0) {
      return { record, lines: stored, created: false };
    }
    const parsed = await this.parsers.for(file.billerCode).parse(file);
    return this.finish(record, parsed, false);
  }

  private async finish(
    record: SettlementRecord,
    parsed: SettlementLine[],
    created: boolean,
  ): Promise<SettlementImportResult> {
    await this.lines.saveMany(record.settlementRecordId, parsed);
    const processed = await this.records.save({ ...record, status: 'PROCESSED' });
    const lines = await this.lines.findByRecord(record.settlementRecordId);
    return { record: processed, lines, created };
  }
}
