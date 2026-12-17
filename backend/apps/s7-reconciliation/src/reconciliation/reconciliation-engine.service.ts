import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { DiscrepancyType, ReconciliationRun } from '@prisma/client';
import { SettlementRecordRepository } from './repositories/settlement-record.repository';
import { SettlementLineRepository } from './repositories/settlement-line.repository';
import { ReconciliationRunRepository } from './repositories/reconciliation-run.repository';
import { ReconciliationDiscrepancyRepository } from './repositories/reconciliation-discrepancy.repository';
import { PaymentReadPort } from './ports/payment-read-port.port';
import { DiscrepancyClassifier } from './discrepancy-classifier.service';
import { cairoBusinessDayRange, formatBusinessDate } from '../common/business-day';
import type { PaymentSnapshot } from './domain/settlement';

interface Finding {
  paymentRef: string | null;
  type: DiscrepancyType;
}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

/**
 * Compares one imported settlement record with S7's payment projection and
 * records a run plus its discrepancies. It is idempotent per settlement record
 * and never mutates balances or another service's schema.
 */
@Injectable()
export class ReconciliationEngine {
  private readonly logger = new Logger(ReconciliationEngine.name);

  constructor(
    private readonly records: SettlementRecordRepository,
    private readonly lines: SettlementLineRepository,
    private readonly runs: ReconciliationRunRepository,
    private readonly discrepancies: ReconciliationDiscrepancyRepository,
    private readonly payments: PaymentReadPort,
    private readonly classifier: DiscrepancyClassifier,
  ) {}

  async reconcile(businessDate: Date, billerId: string): Promise<ReconciliationRun> {
    const record = await this.records.findByBillerAndDate(billerId, businessDate);
    if (!record) {
      throw new NotFoundException(
        `No settlement record for ${billerId} on ${formatBusinessDate(businessDate)}`,
      );
    }

    const existing = await this.runs.findBySettlementRecord(record.settlementRecordId);
    if (existing) {
      return existing;
    }

    const runNo = (await this.runs.count({ businessDate, billerId })) + 1;
    let run: ReconciliationRun;
    try {
      run = await this.runs.startWithAudit(
        {
          settlementRecord: {
            connect: { settlementRecordId: record.settlementRecordId },
          },
          billerId,
          businessDate,
          runNo,
          status: 'RUNNING',
          startedAt: new Date(),
        },
        `settlement record ${record.settlementRecordId}`,
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        const concurrent = await this.runs.findBySettlementRecord(record.settlementRecordId);
        if (concurrent) {
          return concurrent;
        }
      }
      throw error;
    }

    try {
      const { from, to } = cairoBusinessDayRange(formatBusinessDate(businessDate));
      const [storedLines, snapshots] = await Promise.all([
        this.lines.findByRecord(record.settlementRecordId),
        this.payments.findByDate(from, to, billerId),
      ]);
      const findings = this.compare(storedLines, snapshots);
      const detectedAt = new Date();
      await this.discrepancies.createMany(
        findings.map((finding) => ({
          runId: run.runId,
          settlementRecordId: record.settlementRecordId,
          billerId,
          paymentRef: finding.paymentRef,
          discrepancyType: finding.type,
          status: 'OPEN' as const,
          detectedAt,
        })),
      );
      return await this.runs.finishWithAudit(
        run.runId,
        'COMPLETED',
        `${findings.length} discrepancies`,
      );
    } catch (error) {
      this.logger.error(`reconciliation run ${run.runId} failed`);
      await this.runs.finishWithAudit(run.runId, 'FAILED', 'reconciliation error');
      throw error;
    }
  }

  private compare(
    storedLines: Awaited<ReturnType<SettlementLineRepository['findByRecord']>>,
    snapshots: PaymentSnapshot[],
  ): Finding[] {
    const byRef = new Map(snapshots.map((snapshot) => [snapshot.paymentRef, snapshot]));
    const matched = new Set<string>();
    const findings: Finding[] = [];

    for (const line of storedLines) {
      const local =
        (line.paymentRef ? byRef.get(line.paymentRef) : undefined) ??
        (line.billerReference
          ? snapshots.find((snapshot) => snapshot.billerReference === line.billerReference)
          : undefined) ??
        null;
      if (local) {
        matched.add(local.paymentRef);
      }
      const type = this.classifier.classify(local, line);
      if (type) {
        findings.push({ paymentRef: line.paymentRef ?? local?.paymentRef ?? null, type });
      }
    }

    for (const snapshot of snapshots) {
      if (matched.has(snapshot.paymentRef)) {
        continue;
      }
      const type = this.classifier.classify(snapshot, null);
      if (type) {
        findings.push({ paymentRef: snapshot.paymentRef, type });
      }
    }
    return findings;
  }
}
