import { randomUUID } from 'node:crypto';
import type {
  Prisma,
  ReconciliationDiscrepancy,
  ReconciliationRun,
  SettlementRecord,
} from '@prisma/client';
import { Money, PAYMENT_STATES } from '@paylink/platform';
import {
  ReconciliationRunRepository,
  ReconciliationRunFilter,
  ReconciliationRunPage,
  ReconciliationRunQuery,
  ReconciliationRunSummary,
  ReconciliationRunWithSettlement,
} from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-run.repository';
import {
  ReconciliationDiscrepancyFilter,
  ReconciliationDiscrepancyPage,
  ReconciliationDiscrepancyQuery,
  ReconciliationDiscrepancyRepository,
} from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-discrepancy.repository';
import {
  DailyPaymentAnalytics,
  PaymentAnalyticsRepository,
  ReconProjectionEvent,
} from '../../apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository';
import { PaymentAnalyticsRow } from '../../apps/s7-reconciliation/src/admin-analytics/domain/payment-analytics-row';
import { SettlementRecordRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/settlement-record.repository';
import {
  SettlementLineRepository,
  type StoredSettlementLine,
} from '../../apps/s7-reconciliation/src/reconciliation/repositories/settlement-line.repository';
import { PaymentReadPort } from '../../apps/s7-reconciliation/src/reconciliation/ports/payment-read-port.port';
import type {
  PaymentSnapshot,
  SettlementLine,
} from '../../apps/s7-reconciliation/src/reconciliation/domain/settlement';

/** Minimal exact two-place decimal for unit fakes that only call `toFixed`. */
export const testDecimal = (value: string): Prisma.Decimal => {
  const [whole, fraction = ''] = value.split('.');
  const minor = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  return {
    toFixed: (places = 2) => {
      if (places !== 2) throw new Error('testDecimal supports two places');
      const cents = (absolute % 100n).toString().padStart(2, '0');
      return `${negative ? '-' : ''}${absolute / 100n}.${cents}`;
    },
  } as unknown as Prisma.Decimal;
};

export const makeRun = (overrides: Partial<ReconciliationRun> = {}): ReconciliationRun => ({
  runId: randomUUID(),
  runNo: 1,
  settlementRecordId: randomUUID(),
  billerId: randomUUID(),
  businessDate: new Date('2026-12-03T00:00:00.000Z'),
  status: 'COMPLETED',
  startedByStaffId: null,
  startedAt: new Date('2026-12-04T02:00:00.000Z'),
  completedAt: new Date('2026-12-04T02:10:00.000Z'),
  ...overrides,
});

export const makeSettlement = (overrides: Partial<SettlementRecord> = {}): SettlementRecord => ({
  settlementRecordId: randomUUID(),
  billerId: randomUUID(),
  fileName: 'netco-2026-12-03.csv',
  businessDate: new Date('2026-12-03T00:00:00.000Z'),
  checksum: 'a'.repeat(64),
  totalEgp: testDecimal('184230.50'),
  importedAt: new Date('2026-12-04T01:00:00.000Z'),
  status: 'PROCESSED',
  ...overrides,
});

export const makeDiscrepancy = (
  overrides: Partial<ReconciliationDiscrepancy> = {},
): ReconciliationDiscrepancy => ({
  discrepancyId: randomUUID(),
  runId: randomUUID(),
  settlementRecordId: null,
  billerId: randomUUID(),
  paymentRef: 'PL-2026-000123',
  discrepancyType: 'STALE_SUCCESS',
  status: 'OPEN',
  detectedAt: new Date('2026-12-04T02:00:00.000Z'),
  resolvedByStaffId: null,
  resolutionNotes: null,
  ...overrides,
});

export const makeAnalyticsRow = (
  state: (typeof PAYMENT_STATES)[number],
  values: Partial<{
    billerId: string;
    paymentCount: number;
    paymentAmountEgp: string;
    feeEgp: string;
    commissionEgp: string;
  }> = {},
): PaymentAnalyticsRow =>
  new PaymentAnalyticsRow(
    values.billerId ?? randomUUID(),
    state,
    values.paymentCount ?? 1,
    Money.from(values.paymentAmountEgp ?? '10.00'),
    Money.from(values.feeEgp ?? '0.50'),
    Money.from(values.commissionEgp ?? '0.25'),
  );

export class FakeReconciliationRunRepository extends ReconciliationRunRepository {
  readonly rows: ReconciliationRun[] = [];
  readonly settlements = new Map<string, SettlementRecord>();
  readonly discrepancyCounts = new Map<string, number>();
  readonly audits: Array<{ action: string; entityId: string; reason: string }> = [];
  lastQuery?: ReconciliationRunQuery;
  lastCount?: ReconciliationRunFilter;

  seed(run: ReconciliationRun, settlement = makeSettlement()): ReconciliationRun {
    this.rows.push(run);
    this.settlements.set(run.runId, {
      ...settlement,
      settlementRecordId: run.settlementRecordId,
    });
    return run;
  }

  async save(run: ReconciliationRun): Promise<ReconciliationRun> {
    const index = this.rows.findIndex((row) => row.runId === run.runId);
    if (index >= 0) this.rows[index] = run;
    else this.rows.push(run);
    return run;
  }

  async findById(id: string): Promise<ReconciliationRunWithSettlement | null> {
    const run = this.rows.find((row) => row.runId === id);
    const settlementRecord = this.settlements.get(id);
    return run && settlementRecord ? { ...run, settlementRecord } : null;
  }

  async findByDate(date: Date, billerId: string): Promise<ReconciliationRun[]> {
    return this.rows.filter(
      (run) => run.businessDate.getTime() === date.getTime() && run.billerId === billerId,
    );
  }

  async findBySettlementRecord(settlementRecordId: string): Promise<ReconciliationRun | null> {
    return this.rows.find((run) => run.settlementRecordId === settlementRecordId) ?? null;
  }

  async findMany(): Promise<ReconciliationRun[]> {
    return this.rows;
  }

  async search(query: ReconciliationRunQuery): Promise<ReconciliationRunPage> {
    this.lastQuery = query;
    const ordered = this.filtered(query)
      .sort(
        (left, right) =>
          right.startedAt.getTime() - left.startedAt.getTime() ||
          right.runId.localeCompare(left.runId),
      )
      .filter((run) => {
        if (!query.cursor) return true;
        return (
          run.startedAt < query.cursor.startedAt ||
          (run.startedAt.getTime() === query.cursor.startedAt.getTime() &&
            run.runId < query.cursor.runId)
        );
      });

    const page = ordered.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((run) => this.summary(run)),
      nextCursor:
        ordered.length > query.limit && last
          ? { startedAt: last.startedAt, runId: last.runId }
          : null,
    };
  }

  async count(filter: ReconciliationRunFilter): Promise<number> {
    this.lastCount = filter;
    return this.filtered(filter).length;
  }

  async create(data: Prisma.ReconciliationRunCreateInput): Promise<ReconciliationRun> {
    const connect = data.settlementRecord as
      { connect?: { settlementRecordId?: string } } | undefined;
    const run = {
      runId: randomUUID(),
      runNo: data.runNo,
      settlementRecordId: connect?.connect?.settlementRecordId ?? randomUUID(),
      billerId: data.billerId,
      businessDate: data.businessDate as Date,
      status: 'RUNNING',
      startedByStaffId: null,
      startedAt: data.startedAt instanceof Date ? data.startedAt : new Date(),
      completedAt: null,
    } as ReconciliationRun;
    this.rows.push(run);
    return run;
  }

  async startWithAudit(
    data: Prisma.ReconciliationRunCreateInput,
    reason: string,
  ): Promise<ReconciliationRun> {
    const run = await this.create(data);
    this.audits.push({
      action: 'RECONCILIATION_RUN_STARTED',
      entityId: run.runId,
      reason,
    });
    return run;
  }

  async finishWithAudit(
    runId: string,
    status: 'COMPLETED' | 'FAILED',
    reason: string,
  ): Promise<ReconciliationRun> {
    const run = this.rows.find((row) => row.runId === runId);
    if (!run) throw new Error(`run ${runId} not found`);
    if (run.status === 'RUNNING') {
      run.status = status;
      run.completedAt = new Date();
      this.audits.push({
        action:
          status === 'COMPLETED' ? 'RECONCILIATION_RUN_COMPLETED' : 'RECONCILIATION_RUN_FAILED',
        entityId: runId,
        reason,
      });
    }
    return run;
  }

  private filtered(filter: ReconciliationRunFilter): ReconciliationRun[] {
    return this.rows.filter(
      (run) =>
        (!filter.businessDate || run.businessDate.getTime() === filter.businessDate.getTime()) &&
        (!filter.billerId || run.billerId === filter.billerId) &&
        (!filter.status || run.status === filter.status),
    );
  }

  private summary(run: ReconciliationRun): ReconciliationRunSummary {
    const settlement = this.settlements.get(run.runId);
    return {
      run,
      settlementTotalEgp: settlement?.totalEgp ?? testDecimal('0.00'),
      discrepancyCount: this.discrepancyCounts.get(run.runId) ?? 0,
    };
  }
}

export class FakeReconciliationDiscrepancyRepository extends ReconciliationDiscrepancyRepository {
  readonly rows: ReconciliationDiscrepancy[] = [];
  lastQuery?: ReconciliationDiscrepancyQuery;
  lastCount?: ReconciliationDiscrepancyFilter;

  seed(...rows: ReconciliationDiscrepancy[]): void {
    this.rows.push(...rows);
  }

  async save(discrepancy: ReconciliationDiscrepancy): Promise<ReconciliationDiscrepancy> {
    const index = this.rows.findIndex((row) => row.discrepancyId === discrepancy.discrepancyId);
    if (index >= 0) this.rows[index] = discrepancy;
    else this.rows.push(discrepancy);
    return discrepancy;
  }

  async findByRun(
    runId: string,
    status?: ReconciliationDiscrepancy['status'],
  ): Promise<ReconciliationDiscrepancy[]> {
    return this.rows
      .filter((row) => row.runId === runId && (!status || row.status === status))
      .sort(
        (left, right) =>
          left.detectedAt.getTime() - right.detectedAt.getTime() ||
          left.discrepancyId.localeCompare(right.discrepancyId),
      );
  }

  async findById(id: string): Promise<ReconciliationDiscrepancy | null> {
    return this.rows.find((row) => row.discrepancyId === id) ?? null;
  }

  async findMany(): Promise<ReconciliationDiscrepancy[]> {
    return this.rows;
  }

  async search(query: ReconciliationDiscrepancyQuery): Promise<ReconciliationDiscrepancyPage> {
    this.lastQuery = query;
    const ordered = this.filtered(query)
      .sort(
        (left, right) =>
          right.detectedAt.getTime() - left.detectedAt.getTime() ||
          right.discrepancyId.localeCompare(left.discrepancyId),
      )
      .filter((row) => {
        if (!query.cursor) return true;
        return (
          row.detectedAt < query.cursor.detectedAt ||
          (row.detectedAt.getTime() === query.cursor.detectedAt.getTime() &&
            row.discrepancyId < query.cursor.discrepancyId)
        );
      });

    const page = ordered.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: page,
      nextCursor:
        ordered.length > query.limit && last
          ? { detectedAt: last.detectedAt, discrepancyId: last.discrepancyId }
          : null,
    };
  }

  async count(filter: ReconciliationDiscrepancyFilter): Promise<number> {
    this.lastCount = filter;
    return this.filtered(filter).length;
  }

  async create(
    data: Prisma.ReconciliationDiscrepancyCreateInput,
  ): Promise<ReconciliationDiscrepancy> {
    return data as unknown as ReconciliationDiscrepancy;
  }

  async createMany(data: Prisma.ReconciliationDiscrepancyCreateManyInput[]): Promise<number> {
    let created = 0;
    for (const item of data) {
      const duplicate = this.rows.some(
        (row) =>
          row.runId === item.runId &&
          row.paymentRef === item.paymentRef &&
          row.discrepancyType === item.discrepancyType,
      );
      if (duplicate) continue;
      this.rows.push({
        discrepancyId: randomUUID(),
        runId: item.runId,
        settlementRecordId: item.settlementRecordId ?? null,
        billerId: item.billerId,
        paymentRef: item.paymentRef ?? null,
        discrepancyType: item.discrepancyType,
        status: item.status ?? 'OPEN',
        detectedAt: item.detectedAt instanceof Date ? item.detectedAt : new Date(),
        resolvedByStaffId: null,
        resolutionNotes: null,
      });
      created += 1;
    }
    return created;
  }

  private filtered(filter: ReconciliationDiscrepancyFilter): ReconciliationDiscrepancy[] {
    return this.rows.filter(
      (row) =>
        (!filter.runId || row.runId === filter.runId) &&
        (!filter.status || row.status === filter.status) &&
        (!filter.discrepancyType || row.discrepancyType === filter.discrepancyType) &&
        (!filter.paymentRef || row.paymentRef === filter.paymentRef),
    );
  }
}

export class FakePaymentAnalyticsRepository extends PaymentAnalyticsRepository {
  rows: PaymentAnalyticsRow[] = [];
  asOf: Date | null = null;
  lagSeconds: number | null = null;
  lastQuery?: { from: Date; to: Date; billerId?: string };

  async aggregateDaily(from: Date, to: Date, billerId?: string): Promise<DailyPaymentAnalytics> {
    this.lastQuery = { from, to, billerId };
    return { rows: this.rows, asOf: this.asOf, lagSeconds: this.lagSeconds };
  }

  async findById(): Promise<null> {
    return null;
  }

  async append(): Promise<void> {
    return undefined;
  }

  async appendOnce(): Promise<boolean> {
    return true;
  }

  async findRange(): Promise<ReconProjectionEvent[]> {
    return [];
  }
}

export class FakeSettlementRecordRepository extends SettlementRecordRepository {
  readonly rows: SettlementRecord[] = [];

  async save(record: SettlementRecord): Promise<SettlementRecord> {
    const index = this.rows.findIndex(
      (row) => row.settlementRecordId === record.settlementRecordId,
    );
    if (index >= 0) this.rows[index] = record;
    else this.rows.push(record);
    return record;
  }

  async findById(id: string): Promise<SettlementRecord | null> {
    return this.rows.find((row) => row.settlementRecordId === id) ?? null;
  }

  async findByBillerAndDate(
    billerId: string,
    businessDate: Date,
  ): Promise<SettlementRecord | null> {
    return (
      this.rows.find(
        (row) => row.billerId === billerId && row.businessDate.getTime() === businessDate.getTime(),
      ) ?? null
    );
  }

  async findByFile(
    billerId: string,
    businessDate: Date,
    fileName: string,
  ): Promise<SettlementRecord | null> {
    return (
      this.rows.find(
        (row) =>
          row.billerId === billerId &&
          row.businessDate.getTime() === businessDate.getTime() &&
          row.fileName === fileName,
      ) ?? null
    );
  }

  async findPendingForDate(businessDate: Date): Promise<SettlementRecord[]> {
    return this.rows.filter((row) => row.businessDate.getTime() === businessDate.getTime());
  }

  async findMany(): Promise<SettlementRecord[]> {
    return this.rows;
  }

  async create(data: Prisma.SettlementRecordCreateInput): Promise<SettlementRecord> {
    const record = {
      settlementRecordId: randomUUID(),
      importedAt: new Date(),
      status: 'IMPORTED',
      ...data,
      totalEgp: testDecimal(String(data.totalEgp)),
    } as unknown as SettlementRecord;
    this.rows.push(record);
    return record;
  }
}

export class FakeSettlementLineRepository extends SettlementLineRepository {
  readonly byRecord = new Map<string, StoredSettlementLine[]>();

  async saveMany(settlementRecordId: string, lines: SettlementLine[]): Promise<number> {
    const stored = this.byRecord.get(settlementRecordId) ?? [];
    let added = 0;
    for (const line of lines) {
      if (stored.some((row) => row.lineNo === line.lineNo)) continue;
      stored.push({
        settlementLineId: randomUUID(),
        lineNo: line.lineNo,
        paymentRef: line.paymentRef,
        billerReference: line.billerReference ?? null,
        amountEgp: line.amountEgp,
        status: line.status,
        outcome: line.outcome,
      });
      added += 1;
    }
    this.byRecord.set(settlementRecordId, stored);
    return added;
  }

  async findByRecord(settlementRecordId: string): Promise<StoredSettlementLine[]> {
    return this.byRecord.get(settlementRecordId) ?? [];
  }

  async countByRecord(settlementRecordId: string): Promise<number> {
    return (this.byRecord.get(settlementRecordId) ?? []).length;
  }
}

export class FakePaymentReadPort extends PaymentReadPort {
  snapshots: PaymentSnapshot[] = [];
  lastQuery?: { from: Date; to: Date; billerId?: string };

  async findByDate(from: Date, to: Date, billerId?: string): Promise<PaymentSnapshot[]> {
    this.lastQuery = { from, to, billerId };
    return this.snapshots;
  }

  async findByRef(paymentRef: string): Promise<PaymentSnapshot | null> {
    return this.snapshots.find((snapshot) => snapshot.paymentRef === paymentRef) ?? null;
  }
}
