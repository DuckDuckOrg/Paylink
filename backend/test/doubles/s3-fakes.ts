import { Money } from '@paylink/platform';
import type { SagaStatus } from '@prisma/client';
import { CommissionCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/commission-calculator.service';
import { FeeCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-calculator.service';
import { FeeRuleVersioningService } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-rule-versioning-service.service';
import { FeeMath } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-math';
import { FlatFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/flat-fee-strategy.service';
import { PercentWithFloorStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/percent-with-floor-strategy.service';
import { FeesCommissionsService } from '../../apps/s3-payment-orchestration/src/fees-commissions/fees-commissions.service';
import { PromotionPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/promotion-policy.service';
import { QuoteFactory } from '../../apps/s3-payment-orchestration/src/fees-commissions/quote-factory.service';
import { RoundingPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/rounding-policy.service';
import { TieredFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/tiered-fee-strategy.service';
import { ZeroFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/zero-fee-strategy.service';
import type { AgentCommission } from '../../apps/s3-payment-orchestration/src/fees-commissions/entities/agent-commission.entity';
import type { FeeRule } from '../../apps/s3-payment-orchestration/src/fees-commissions/entities/fee-rule.entity';
import type { Promotion } from '../../apps/s3-payment-orchestration/src/fees-commissions/entities/promotion.entity';
import type { Quote } from '../../apps/s3-payment-orchestration/src/fees-commissions/entities/quote.entity';
import { AgentCommissionRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/agent-commission.repository';
import {
  FeeRuleRepository,
  FeeRuleVersionConflictError,
  type FeeRulePageQuery,
  type NewFeeRule,
} from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/fee-rule.repository';
import {
  PromotionRepository,
  type NewPromotion,
  type PromotionPageQuery,
} from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/promotion.repository';
import { QuoteRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/quote.repository';
import {
  ActorContextPort,
  type ActorContext,
} from '../../apps/s3-payment-orchestration/src/payments/ports/actor-context.port';
import { BusinessCalendar } from '../../apps/s3-payment-orchestration/src/payments/business-calendar.service';
import type { IdempotencyClaim } from '../../apps/s3-payment-orchestration/src/payments/domain/idempotency-claim';
import type { IdempotencyResponse } from '../../apps/s3-payment-orchestration/src/payments/domain/idempotency-response';
import type { IdempotencyRecord } from '../../apps/s3-payment-orchestration/src/payments/entities/idempotency-record.entity';
import type { Payment } from '../../apps/s3-payment-orchestration/src/payments/entities/payment.entity';
import type { PaymentSearchFilter } from '../../apps/s3-payment-orchestration/src/payments/dto/payment-search.filter';
import type { PaymentRetry } from '../../apps/s3-payment-orchestration/src/payments/entities/payment-retry.entity';
import type { PaymentStateHistory } from '../../apps/s3-payment-orchestration/src/payments/entities/payment-state-history.entity';
import { IdempotencyStore } from '../../apps/s3-payment-orchestration/src/payments/idempotency-store.service';
import { IdempotencyRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/idempotency-record.repository';
import { PaymentBlockPolicy } from '../../apps/s3-payment-orchestration/src/payments/payment-block-policy.service';
import { PaymentReferenceGenerator } from '../../apps/s3-payment-orchestration/src/payments/payment-reference-generator.service';
import { PaymentFundsService } from '../../apps/s3-payment-orchestration/src/payments/payment-funds.service';
import { EscalationService } from '../../apps/s3-payment-orchestration/src/payments/escalation-service.service';
import { ProcessedEventRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/processed-event.repository';
import { BillerPaymentQueryAdapter } from '../../apps/s3-payment-orchestration/src/unknown-resolution/adapters/biller-payment-query.adapter';
import { OutboxEscalationNotifier } from '../../apps/s3-payment-orchestration/src/unknown-resolution/adapters/outbox-escalation-notifier.adapter';
import { PaymentResultAdapter } from '../../apps/s3-payment-orchestration/src/unknown-resolution/adapters/payment-result.adapter';
import { UnknownResolutionService } from '../../apps/s3-payment-orchestration/src/unknown-resolution/unknown-resolution-service.service';
import { PaymentStateMachine } from '../../apps/s3-payment-orchestration/src/payments/payment-state-machine.service';
import { PaymentAnalyticsProjector } from '../../apps/s3-payment-orchestration/src/payments/payment-analytics.projector';
import { PaymentTransactionManager } from '../../apps/s3-payment-orchestration/src/payments/payment-transaction-manager.service';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { PaymentSearchService } from '../../apps/s3-payment-orchestration/src/payments/payment-search-service.service';
import { PaymentClosedPolicy } from '../../apps/s3-payment-orchestration/src/payments/payment-closed-policy.service';
import {
  AuditPort,
  type AuditEntry,
} from '../../apps/s3-payment-orchestration/src/payments/ports/audit-port.port';
import {
  BillerCatalogPort,
  type BillerServiceDescriptor,
} from '../../apps/s3-payment-orchestration/src/payments/ports/biller-catalog-port.port';
import {
  BillerIntegrationPort,
  type BillerInquiryResult,
  type BillerPayInput,
  type BillerPaymentResult,
  type FieldValue,
} from '../../apps/s3-payment-orchestration/src/payments/ports/biller-integration-port.port';
import {
  FraudCheckPort,
  type FraudDecision,
  type PaymentContext,
} from '../../apps/s3-payment-orchestration/src/payments/ports/fraud-check-port.port';
import {
  LedgerPort,
  type LedgerStepCommand,
  type LedgerStepResult,
} from '../../apps/s3-payment-orchestration/src/payments/ports/ledger-port.port';
import { ManualBlockPort } from '../../apps/s3-payment-orchestration/src/payments/ports/manual-block.port';
import {
  OutboxPort,
  type OutboxAppendInput,
} from '../../apps/s3-payment-orchestration/src/payments/ports/outbox-port.port';
import { VelocityBlockPort } from '../../apps/s3-payment-orchestration/src/payments/ports/velocity-block.port';
import { WalletLookupPort } from '../../apps/s3-payment-orchestration/src/payments/ports/wallet-lookup.port';
import { PaymentRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment.repository';
import { PaymentRetryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment-retry.repository';
import { PaymentStateHistoryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment-state-history.repository';
import { RefundRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-record.repository';
import { RefundRequestRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-request.repository';
import type { RefundIntent } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-recovery.repository';
import { RefundCompletionService } from '../../apps/s3-payment-orchestration/src/payments/refund-completion.service';
import {
  RefundResumePort,
  type RefundCredit,
} from '../../apps/s3-payment-orchestration/src/payments/ports/refund-resume.port';
import type { RefundRecord } from '../../apps/s3-payment-orchestration/src/payments/entities/refund-record.entity';
import type { RefundRequest } from '../../apps/s3-payment-orchestration/src/payments/entities/refund-request.entity';
import { RetryPolicy } from '../../apps/s3-payment-orchestration/src/payments/retry-policy.service';
import { SagaCoordinator } from '../../apps/s3-payment-orchestration/src/payments/saga-coordinator.service';
import {
  SagaRepository,
  type SagaRecord,
  type SagaStepDefinition,
} from '../../apps/s3-payment-orchestration/src/payments/repositories/saga.repository';
import {
  PaymentTransaction,
  PaymentUnitOfWork,
} from '../../apps/s3-payment-orchestration/src/payments/unit-of-work.port';

export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const dec = (value: string): any => ({
  toFixed: (digits = 2) => Number(value).toFixed(digits),
  toString: () => value,
});

export const actor = (overrides: Partial<Record<string, unknown>> = {}) => ({
  actorId: uuid(1),
  actorType: 'CUSTOMER' as const,
  sessionId: uuid(2),
  roles: [] as string[],
  ...overrides,
});

export class MemoryActorContextPort extends ActorContextPort {
  currentActor: ActorContext = actor({
    actorType: 'STAFF',
    roles: ['ADMIN'],
  }) as unknown as ActorContext;
  error?: Error;

  async current(): Promise<ActorContext> {
    if (this.error) throw this.error;
    return this.currentActor;
  }
}

const pendingOf = (transaction?: PaymentTransaction): Array<() => void> | undefined =>
  (transaction?.handle as { pending?: Array<() => void> } | undefined)?.pending;

const bufferOrApply = (transaction: PaymentTransaction | undefined, write: () => void): void => {
  const pending = pendingOf(transaction);
  if (pending) pending.push(write);
  else write();
};

// ------------------------------------------------------------------- fees

export function feeRule(overrides: Partial<FeeRule> & Record<string, unknown> = {}): FeeRule {
  const row = {
    feeRuleId: uuid(100),
    billerId: uuid(10),
    version: 1,
    formulaType: 'FLAT',
    flatAmountEgp: dec('2.50'),
    rateBps: null,
    minFeeEgp: null,
    maxFeeEgp: null,
    tierThresholdEgp: null,
    effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    effectiveTo: null,
    createdByStaffId: uuid(101),
    ...overrides,
  } as any;
  for (const field of ['flatAmountEgp', 'minFeeEgp', 'maxFeeEgp', 'tierThresholdEgp']) {
    if (typeof row[field] === 'string') row[field] = dec(row[field]);
  }
  return row as FeeRule;
}

export function promotion(overrides: Partial<Promotion> & Record<string, unknown> = {}): Promotion {
  const row = {
    promotionId: uuid(200),
    billerId: uuid(10),
    name: 'Promo',
    startsAt: new Date('2026-01-01T00:00:00Z'),
    endsAt: new Date('2026-12-31T23:59:59Z'),
    feeOverrideEgp: null,
    status: 'ACTIVE',
    createdByStaffId: uuid(101),
    ...overrides,
  } as any;
  if (typeof row.feeOverrideEgp === 'string') row.feeOverrideEgp = dec(row.feeOverrideEgp);
  return row as Promotion;
}

const compareFeeRules = (left: FeeRule, right: FeeRule): number =>
  right.effectiveFrom.getTime() - left.effectiveFrom.getTime() ||
  right.version - left.version ||
  right.feeRuleId.localeCompare(left.feeRuleId);

export class MemoryFeeRuleRepository extends FeeRuleRepository {
  readonly rows: FeeRule[] = [];
  readonly writes: Array<{ operation: string; transaction?: PaymentTransaction }> = [];
  conflictsRemaining = 0;

  private add(row: FeeRule): void {
    if (this.rows.some((r) => r.billerId === row.billerId && r.version === row.version)) {
      throw new FeeRuleVersionConflictError();
    }
    this.rows.push(row);
  }

  async save(rule: FeeRule) {
    this.rows.push(rule);
    return rule;
  }
  async findById(id: string) {
    return this.rows.find((row) => row.feeRuleId === id) ?? null;
  }
  async findEffective(billerId: string, date: Date) {
    return (
      this.rows
        .filter(
          (row) =>
            row.billerId === billerId &&
            row.effectiveFrom <= date &&
            (!row.effectiveTo || row.effectiveTo > date),
        )
        .sort((a, b) => b.version - a.version)[0] ?? null
    );
  }
  async findByBiller(billerId: string) {
    return this.rows.filter((row) => row.billerId === billerId);
  }
  async findMany() {
    return this.rows;
  }
  async findMaxVersion(billerId: string) {
    return this.rows
      .filter((row) => row.billerId === billerId)
      .reduce((max, row) => Math.max(max, row.version), 0);
  }
  async findPage(query: FeeRulePageQuery) {
    return this.rows
      .filter(
        (row) =>
          (!query.billerId || row.billerId === query.billerId) &&
          (!query.effectiveAt ||
            (row.effectiveFrom <= query.effectiveAt &&
              (!row.effectiveTo || row.effectiveTo > query.effectiveAt))) &&
          (!query.after ||
            compareFeeRules(row, {
              ...row,
              effectiveFrom: query.after.effectiveFrom,
              version: query.after.version,
              feeRuleId: query.after.feeRuleId,
            }) > 0),
      )
      .sort(compareFeeRules)
      .slice(0, query.take);
  }
  async create(data: NewFeeRule, transaction?: PaymentTransaction) {
    this.writes.push({ operation: 'create', transaction });
    if (this.conflictsRemaining > 0) {
      this.conflictsRemaining -= 1;
      throw new FeeRuleVersionConflictError();
    }
    const row = feeRule({
      ...data,
      feeRuleId: (data as { feeRuleId?: string }).feeRuleId ?? uuid(1000 + this.rows.length + 1),
    });
    bufferOrApply(transaction, () => this.add(row));
    return row;
  }
}

const comparePromotions = (left: Promotion, right: Promotion): number =>
  right.startsAt.getTime() - left.startsAt.getTime() ||
  right.promotionId.localeCompare(left.promotionId);

export class MemoryPromotionRepository extends PromotionRepository {
  readonly rows: Promotion[] = [];
  readonly writes: Array<{ operation: string; transaction?: PaymentTransaction }> = [];

  async save(row: Promotion) {
    this.rows.push(row);
    return row;
  }
  async findById(id: string) {
    return this.rows.find((row) => row.promotionId === id) ?? null;
  }
  async findActive(billerId: string, date: Date) {
    return (
      this.rows.find(
        (row) =>
          row.billerId === billerId &&
          row.status === 'ACTIVE' &&
          row.startsAt <= date &&
          row.endsAt >= date,
      ) ?? null
    );
  }
  async findByBiller(billerId: string) {
    return this.rows.filter((row) => row.billerId === billerId);
  }
  async findMany() {
    return this.rows;
  }
  async findPage(query: PromotionPageQuery) {
    return this.rows
      .filter(
        (row) =>
          (!query.billerId || row.billerId === query.billerId) &&
          (!query.status || row.status === query.status) &&
          (!query.after ||
            comparePromotions(row, {
              ...row,
              startsAt: query.after.startsAt,
              promotionId: query.after.promotionId,
            }) > 0),
      )
      .sort(comparePromotions)
      .slice(0, query.take);
  }
  async create(data: NewPromotion, transaction?: PaymentTransaction) {
    this.writes.push({ operation: 'create', transaction });
    const row = promotion({
      ...data,
      promotionId:
        (data as { promotionId?: string }).promotionId ?? uuid(2000 + this.rows.length + 1),
    });
    bufferOrApply(transaction, () => this.rows.push(row));
    return row;
  }
  async update(id: string, data: any, transaction?: PaymentTransaction) {
    this.writes.push({ operation: 'update', transaction });
    const row = this.rows.find((entry) => entry.promotionId === id);
    if (!row) throw new Error('promotion not found');
    bufferOrApply(transaction, () => Object.assign(row, data));
    return { ...row, ...data } as Promotion;
  }
}

export class MemoryQuoteRepository extends QuoteRepository {
  readonly rows = new Map<string, Quote>();
  private sequence = 0;

  async create(data: any): Promise<Quote> {
    const row = {
      quoteId: data.quoteId ?? uuid(1000 + ++this.sequence),
      customerId: data.customerId,
      billerServiceId: data.billerServiceId,
      feeRuleId: data.feeRuleId,
      feeRuleVersion: data.feeRuleVersion,
      promotionId: data.promotionId ?? null,
      amountEgp: dec(String(data.amountEgp)),
      feeEgp: dec(String(data.feeEgp)),
      totalEgp: dec(String(data.totalEgp)),
      currency: data.currency ?? 'EGP',
      payloadHash: data.payloadHash,
      createdAt: data.createdAt ?? new Date(),
      expiresAt: data.expiresAt,
      consumedAt: null,
    } as Quote;
    this.rows.set(row.quoteId, row);
    return row;
  }
  async save(row: Quote) {
    this.rows.set(row.quoteId, row);
    return row;
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async findMany() {
    return [...this.rows.values()];
  }
  async consume(id: string, now: Date) {
    const row = this.rows.get(id);
    if (!row || row.consumedAt) return false;
    row.consumedAt = now;
    return true;
  }
}

export class MemoryAgentCommissionRepository extends AgentCommissionRepository {
  readonly rows: AgentCommission[] = [];
  readonly reads: Array<{ paymentRef: string; transaction?: PaymentTransaction }> = [];
  async save(row: AgentCommission) {
    this.rows.push(row);
    return row;
  }
  async findByPayment(paymentRef: string, transaction?: PaymentTransaction) {
    this.reads.push({ paymentRef, transaction });
    return this.rows.filter((row) => row.paymentRef === paymentRef);
  }
  async findMany() {
    return this.rows;
  }
  async create(data: any, _transaction?: PaymentTransaction) {
    const row = {
      commissionId: uuid(3000 + this.rows.length),
      ...data,
      baseFeeEgp: dec(String(data.baseFeeEgp)),
      amountEgp: dec(String(data.amountEgp)),
    } as AgentCommission;
    this.rows.push(row);
    return row;
  }
}

// ------------------------------------------------------------ idempotency

export class MemoryIdempotencyRecordRepository extends IdempotencyRecordRepository {
  readonly rows = new Map<string, IdempotencyRecord>();
  readonly completions: Array<PaymentTransaction | undefined> = [];

  private key(record: {
    actorType: string;
    actorId: string;
    endpoint: string;
    idempotencyKey: string;
  }): string {
    return [record.actorType, record.actorId, record.endpoint, record.idempotencyKey].join('|');
  }

  async claim(record: any): Promise<IdempotencyClaim> {
    const key = this.key(record);
    const existing = this.rows.get(key);
    if (existing) {
      return {
        record: existing,
        claimed: false,
        payloadHashMatches: existing.payloadHash === record.payloadHash,
      };
    }
    const row = {
      idempotencyId: uuid(4000 + this.rows.size),
      responseSnapshot: null,
      responseStatus: null,
      paymentRef: null,
      completedAt: null,
      ...record,
    } as IdempotencyRecord;
    this.rows.set(key, row);
    return { record: row, claimed: true, payloadHashMatches: true };
  }

  async find(actorType: any, actorId: string, endpoint: string, key: string) {
    return this.rows.get([actorType, actorId, endpoint, key].join('|')) ?? null;
  }

  async complete(
    record: IdempotencyRecord,
    response: IdempotencyResponse,
    transaction?: PaymentTransaction,
  ) {
    this.completions.push(transaction);
    const row = this.rows.get(this.key(record));
    if (!row) throw new Error('idempotency row not found');
    bufferOrApply(transaction, () => {
      if (row.status === 'COMPLETED') return;
      row.status = 'COMPLETED';
      row.responseStatus = response.status;
      row.responseSnapshot = response.body as any;
      row.completedAt = new Date();
      row.paymentRef = response.paymentRef ?? row.paymentRef;
    });
  }

  async attachPayment(record: IdempotencyRecord, paymentRef: string) {
    const row = this.rows.get(this.key(record));
    if (!row) throw new Error('idempotency row not found');
    if (row.status !== 'IN_FLIGHT') return;
    row.paymentRef = paymentRef;
  }

  async findById(id: string) {
    return [...this.rows.values()].find((row) => row.idempotencyId === id) ?? null;
  }
  async findMany() {
    return [...this.rows.values()];
  }
  async create(data: any) {
    const row = data as IdempotencyRecord;
    this.rows.set(this.key(row), row);
    return row;
  }
}

// --------------------------------------------------------------- payments

let paymentSequence = 0;

export function paymentRow(overrides: Partial<Payment> & Record<string, unknown> = {}): Payment {
  const row = {
    paymentRef: `PL-2026-${String(++paymentSequence).padStart(6, '0')}`,
    customerId: uuid(1),
    agentId: null,
    walletId: uuid(20),
    quoteId: null,
    billerId: uuid(10),
    serviceId: uuid(11),
    amountEgp: dec('100.00'),
    feeEgp: dec('2.50'),
    totalEgp: dec('102.50'),
    currency: 'EGP',
    state: 'INITIATED',
    stateVersion: 0,
    actorType: 'CUSTOMER',
    actorId: uuid(1),
    rejectionReason: null,
    createdAt: new Date('2026-12-04T08:00:00Z'),
    updatedAt: new Date('2026-12-04T08:00:00Z'),
    completedAt: null,
    refundDeadline: null,
    ...overrides,
  } as any;
  for (const field of ['amountEgp', 'feeEgp', 'totalEgp']) {
    if (typeof row[field] === 'string') row[field] = dec(row[field]);
  }
  return row as Payment;
}

export class MemoryPaymentRepository extends PaymentRepository {
  readonly rows = new Map<string, Payment>();
  readonly searchFilters: PaymentSearchFilter[] = [];

  async create(data: any): Promise<Payment> {
    const row = {
      quoteId: null,
      agentId: null,
      rejectionReason: null,
      stateVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      completedAt: null,
      refundDeadline: null,
      ...data,
      amountEgp: dec(String(data.amountEgp)),
      feeEgp: dec(String(data.feeEgp)),
      totalEgp: dec(String(data.totalEgp)),
    } as Payment;
    this.rows.set(row.paymentRef, row);
    return row;
  }

  async save(row: Payment) {
    this.rows.set(row.paymentRef, row);
    return row;
  }
  async findByRef(ref: string) {
    return this.rows.get(ref) ?? null;
  }
  async findByQuoteId(quoteId: string) {
    return [...this.rows.values()].find((row) => row.quoteId === quoteId) ?? null;
  }
  async findDueForRetry() {
    return [...this.rows.values()];
  }
  async search(filter: PaymentSearchFilter = {}) {
    this.searchFilters.push(filter);
    let rows = [...this.rows.values()];
    if (filter.paymentRef) rows = rows.filter((row) => row.paymentRef === filter.paymentRef);
    if (filter.customerId) rows = rows.filter((row) => row.customerId === filter.customerId);
    if (filter.agentId) rows = rows.filter((row) => row.agentId === filter.agentId);
    if (filter.billerId) rows = rows.filter((row) => row.billerId === filter.billerId);
    if (filter.state) rows = rows.filter((row) => row.state === filter.state);
    if (filter.from) rows = rows.filter((row) => row.createdAt >= filter.from!);
    if (filter.to) rows = rows.filter((row) => row.createdAt < filter.to!);
    if (filter.ownerActor) {
      const owner = filter.ownerActor;
      rows = rows.filter((row) =>
        owner.actorType === 'CUSTOMER'
          ? row.customerId === owner.actorId
          : row.agentId === owner.actorId,
      );
    }
    if (filter.after) {
      const after = filter.after;
      rows = rows.filter(
        (row) =>
          row.createdAt < after.createdAt ||
          (row.createdAt.getTime() === after.createdAt.getTime() &&
            row.paymentRef < after.paymentRef),
      );
    }
    rows.sort(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() ||
        (a.paymentRef < b.paymentRef ? 1 : a.paymentRef > b.paymentRef ? -1 : 0),
    );
    return rows.slice(0, filter.limit ?? 25);
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async findMany() {
    return [...this.rows.values()];
  }
  async transition(
    paymentRef: string,
    expectedState: any,
    expectedVersion: number,
    data: any,
  ): Promise<Payment | null> {
    const row = this.rows.get(paymentRef);
    if (!row || row.state !== expectedState || row.stateVersion !== expectedVersion) {
      return null;
    }
    Object.assign(row, data, { stateVersion: row.stateVersion + 1, updatedAt: new Date() });
    return row;
  }
}

let historySequence = 0;

export function historyRow(
  overrides: Partial<PaymentStateHistory> & Record<string, unknown> = {},
): PaymentStateHistory {
  return {
    historyId: uuid(50_000 + ++historySequence),
    paymentRef: 'PL-2026-000001',
    fromState: null,
    toState: 'INITIATED',
    transitionEvent: 'PAYMENT_ACCEPTED',
    expectedStateVersion: 0,
    actorType: 'CUSTOMER',
    actorId: uuid(1),
    reason: null,
    occurredAt: new Date('2026-12-04T08:00:00Z'),
    ...overrides,
  } as PaymentStateHistory;
}

export class MemoryPaymentStateHistoryRepository extends PaymentStateHistoryRepository {
  readonly rows: PaymentStateHistory[] = [];
  async append(history: any) {
    const row = { historyId: uuid(5000 + this.rows.length), ...history } as PaymentStateHistory;
    this.rows.push(row);
    return row;
  }
  async findByPayment(paymentRef: string) {
    return this.rows
      .filter((row) => row.paymentRef === paymentRef)
      .sort(
        (a, b) =>
          a.occurredAt.getTime() - b.occurredAt.getTime() ||
          (a.historyId < b.historyId ? -1 : a.historyId > b.historyId ? 1 : 0),
      );
  }
  async findById(id: string) {
    return this.rows.find((row) => row.historyId === id) ?? null;
  }
  async findMany() {
    return this.rows;
  }
  async create(data: any) {
    return this.append(data);
  }
}

export class MemoryPaymentRetryRepository extends PaymentRetryRepository {
  readonly rows: PaymentRetry[] = [];
  async save(row: PaymentRetry) {
    this.rows.push(row);
    return row;
  }
  async findDue(now: Date = new Date()) {
    return this.rows.filter((row) => row.status === 'PENDING' && row.nextDueAt <= now);
  }
  async claim(retryId: string, expectedAttemptNo: number, now: Date, leaseUntil: Date) {
    const row = this.rows.find((entry) => entry.retryId === retryId);
    if (
      !row ||
      row.attemptNo !== expectedAttemptNo ||
      row.status !== 'PENDING' ||
      row.nextDueAt > now
    ) {
      return false;
    }
    row.nextDueAt = leaseUntil;
    return true;
  }
  async advance(retryId: string, expectedAttemptNo: number, data: any) {
    const row = this.rows.find((entry) => entry.retryId === retryId);
    if (!row || row.attemptNo !== expectedAttemptNo || row.status !== 'PENDING') return false;
    Object.assign(row, data);
    return true;
  }
  async complete(retryId: string, lastResult: string, transaction?: PaymentTransaction) {
    const row = this.rows.find((entry) => entry.retryId === retryId);
    if (!row || row.status !== 'PENDING') return;
    bufferOrApply(transaction, () =>
      Object.assign(row, { status: 'DONE', lastResult: lastResult.slice(0, 255) }),
    );
  }
  async findByPayment(paymentRef: string) {
    return this.rows.filter((row) => row.paymentRef === paymentRef);
  }
  async findById(id: string) {
    return this.rows.find((row) => row.retryId === id) ?? null;
  }
  async findMany() {
    return this.rows;
  }
  async create(data: any) {
    const row = {
      retryId: uuid(6000 + this.rows.length),
      ...data,
      createdAt: (data as { createdAt?: Date }).createdAt ?? new Date(),
    } as PaymentRetry;
    this.rows.push(row);
    return row;
  }
}

let refundRecordSequence = 0;

export function refundRecordRow(
  overrides: Partial<RefundRecord> & Record<string, unknown> = {},
): RefundRecord {
  const row = {
    refundId: uuid(70_000 + ++refundRecordSequence),
    paymentRef: 'PL-2026-000001',
    refundRequestId: null,
    refundType: 'HOLD_RELEASE',
    principalEgp: dec('100.00'),
    feeEgp: dec('2.50'),
    commissionEgp: dec('0.00'),
    status: 'POSTED',
    ledgerTransactionId: null,
    auditId: null,
    reason: null,
    createdAt: new Date('2026-12-04T08:00:00Z'),
    ...overrides,
  } as any;
  for (const field of ['principalEgp', 'feeEgp', 'commissionEgp']) {
    if (typeof row[field] === 'string') row[field] = dec(row[field]);
  }
  return row as RefundRecord;
}

export class MemoryRefundRecordRepository extends RefundRecordRepository {
  readonly rows: any[] = [];
  async create(data: any) {
    const row = { refundId: uuid(7000 + this.rows.length), ...data };
    this.rows.push(row);
    return row;
  }
  async findByPayment(paymentRef: string) {
    return this.rows.filter((row) => row.paymentRef === paymentRef);
  }
}

let refundRequestSequence = 0;

export function refundRequestRow(
  overrides: Partial<RefundRequest> & Record<string, unknown> = {},
): RefundRequest {
  return {
    refundRequestId: uuid(60_000 + ++refundRequestSequence),
    paymentRef: 'PL-2026-000001',
    requestedByCustomerId: uuid(1),
    priorState: 'COMPLETED',
    refundDeadline: new Date('2027-01-01T00:00:00Z'),
    reason: 'duplicate',
    status: 'REQUESTED',
    approvalId: null,
    decisionId: null,
    approvedByStaffId: null,
    auditId: null,
    requestedAt: new Date('2026-12-10T00:00:00Z'),
    decidedAt: null,
    attempts: 0,
    nextAttemptAt: null,
    lastError: null,
    ...overrides,
  } as RefundRequest;
}

export class MemoryRefundRequestRepository extends RefundRequestRepository {
  readonly rows: RefundRequest[] = [];
  async findByPayment(paymentRef: string) {
    return this.rows
      .filter((row) => row.paymentRef === paymentRef)
      .sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime());
  }
  async findById(refundRequestId: string) {
    return this.rows.find((row) => row.refundRequestId === refundRequestId) ?? null;
  }
  async findOpenByPayment(paymentRef: string) {
    return (
      this.rows.find((row) => row.paymentRef === paymentRef && row.status === 'REQUESTED') ?? null
    );
  }
  async create(data: any, transaction?: PaymentTransaction) {
    if (this.rows.some((row) => row.paymentRef === data.paymentRef && row.status === 'REQUESTED')) {
      throw new Error('refund_request_payment_ref_requested_key');
    }
    const row = refundRequestRow(data);
    bufferOrApply(transaction, () => this.rows.push(row));
    return row;
  }
  async markApproval(
    refundRequestId: string,
    approvalId: string,
    staffId: string,
    transaction?: PaymentTransaction,
  ) {
    const row = this.rows.find((entry) => entry.refundRequestId === refundRequestId);
    if (!row || row.status !== 'REQUESTED' || row.approvalId) return false;
    bufferOrApply(transaction, () =>
      Object.assign(row, { approvalId, approvedByStaffId: staffId }),
    );
    return true;
  }
  async approve(
    refundRequestId: string,
    approvalId: string,
    now: Date,
    transaction?: PaymentTransaction,
  ) {
    const row = this.rows.find((entry) => entry.refundRequestId === refundRequestId);
    if (!row || row.status !== 'REQUESTED' || row.approvalId !== approvalId) return null;
    bufferOrApply(transaction, () => Object.assign(row, { status: 'APPROVED', decidedAt: now }));
    return { ...row, status: 'APPROVED', decidedAt: now };
  }
  async reject(
    refundRequestId: string,
    decisionId: string,
    now: Date,
    transaction?: PaymentTransaction,
  ) {
    const row = this.rows.find((entry) => entry.refundRequestId === refundRequestId);
    if (!row || row.status !== 'REQUESTED' || row.approvalId) return null;
    bufferOrApply(transaction, () =>
      Object.assign(row, { status: 'REJECTED', decisionId, decidedAt: now }),
    );
    return { ...row, status: 'REJECTED', decisionId, decidedAt: now };
  }
}

export class MemoryRefundResumePort extends RefundResumePort {
  readonly calls: string[] = [];
  readonly credits = new Map<string, RefundCredit>();
  failBeforeCredit = 0;
  failAfterCredit = 0;

  async credit(intent: RefundIntent): Promise<RefundCredit> {
    this.calls.push(intent.refundRequestId);
    if (this.failBeforeCredit > 0) {
      this.failBeforeCredit -= 1;
      throw new Error('timeout before credit');
    }
    let credit = this.credits.get(intent.refundRequestId);
    if (!credit) {
      credit = { ledgerTransactionId: uuid(9000 + this.credits.size) };
      this.credits.set(intent.refundRequestId, credit);
    }
    if (this.failAfterCredit > 0) {
      this.failAfterCredit -= 1;
      throw new Error('timeout after credit');
    }
    return credit;
  }
}

// ---------------------------------------------------------- side effects

export class MemoryAuditPort extends AuditPort {
  readonly entries: AuditEntry[] = [];
  readonly transactions: Array<PaymentTransaction | undefined> = [];
  failNext = false;
  async record(entry: AuditEntry, transaction?: PaymentTransaction) {
    this.transactions.push(transaction);
    if (this.failNext) throw new Error('audit store unavailable');
    bufferOrApply(transaction, () => this.entries.push(entry));
  }
}

export class MemoryOutboxPort extends OutboxPort {
  readonly events: OutboxAppendInput[] = [];
  async append(input: OutboxAppendInput, transaction?: PaymentTransaction) {
    bufferOrApply(transaction, () => this.events.push(input));
  }
}

export class MemoryUnitOfWork extends PaymentUnitOfWork {
  runs = 0;
  commits = 0;
  rollbacks = 0;
  async run<T>(work: (transaction: PaymentTransaction) => Promise<T>): Promise<T> {
    this.runs += 1;
    const pending: Array<() => void> = [];
    try {
      const result = await work(new PaymentTransaction({ pending }));
      for (const write of pending) write();
      this.commits += 1;
      return result;
    } catch (error) {
      this.rollbacks += 1;
      throw error;
    }
  }
}

// ---------------------------------------------------------------- ledger

export class MemoryLedgerPort extends LedgerPort {
  readonly steps = new Map<string, LedgerStepResult>();
  readonly calls: Array<{ operation: string; sagaId: string; step: string }> = [];
  readonly commands: LedgerStepCommand[] = [];
  holdCount = 0;
  settleCount = 0;
  releaseCount = 0;
  refuseHold = false;
  refuseSettle = false;
  refuseRelease = false;
  /** Commits the hold but reports UNKNOWN, like a lost HTTP response. */
  timeoutHoldAfterCommit = false;
  /** Reports UNKNOWN without committing anything. */
  timeoutHoldBeforeCommit = false;
  /** Commits the settle step but reports UNKNOWN, like a lost HTTP response. */
  timeoutSettleAfterCommit = false;
  /** Commits the release step but reports UNKNOWN, like a lost HTTP response. */
  timeoutReleaseAfterCommit = false;

  constructor(readonly trace?: string[]) {
    super();
  }

  private key(sagaId: string, step: string) {
    return `${sagaId}:${step}`;
  }

  private traceCall(operation: string, command: LedgerStepCommand): void {
    this.calls.push({ operation, sagaId: command.sagaId, step: command.step });
    this.commands.push(command);
    this.trace?.push(`ledger:${operation}`);
  }

  private record(operation: string, command: LedgerStepCommand): LedgerStepResult {
    this.traceCall(operation, command);
    return this.steps.get(this.key(command.sagaId, command.step))!;
  }

  async holdFunds(command: LedgerStepCommand): Promise<LedgerStepResult> {
    const existing = this.steps.get(this.key(command.sagaId, command.step));
    if (existing) return this.record('hold', command);
    if (this.refuseHold) {
      const result: LedgerStepResult = { status: 'REFUSED', reason: 'INSUFFICIENT_FUNDS' };
      this.steps.set(this.key(command.sagaId, command.step), result);
      return this.record('hold', command);
    }
    if (this.timeoutHoldBeforeCommit) {
      return { status: 'UNKNOWN' };
    }
    this.holdCount += 1;
    this.steps.set(this.key(command.sagaId, command.step), {
      status: 'DONE',
      ledgerTransactionId: uuid(8000 + this.holdCount),
    });
    if (this.timeoutHoldAfterCommit) {
      return { status: 'UNKNOWN' };
    }
    return this.record('hold', command);
  }

  async settleHold(command: LedgerStepCommand): Promise<LedgerStepResult> {
    const existing = this.steps.get(this.key(command.sagaId, command.step));
    if (existing) return this.record('settle', command);
    if (this.refuseSettle) {
      const result: LedgerStepResult = { status: 'REFUSED', reason: 'S2_REFUSED' };
      this.steps.set(this.key(command.sagaId, command.step), result);
      return this.record('settle', command);
    }
    this.settleCount += 1;
    this.steps.set(this.key(command.sagaId, command.step), {
      status: 'DONE',
      ledgerTransactionId: uuid(9000 + this.settleCount),
    });
    if (this.timeoutSettleAfterCommit) {
      this.traceCall('settle', command);
      return { status: 'UNKNOWN' };
    }
    return this.record('settle', command);
  }

  async releaseHold(command: LedgerStepCommand): Promise<LedgerStepResult> {
    const existing = this.steps.get(this.key(command.sagaId, command.step));
    if (existing) return this.record('release', command);
    if (this.refuseRelease) {
      const result: LedgerStepResult = { status: 'REFUSED', reason: 'S2_REFUSED' };
      this.steps.set(this.key(command.sagaId, command.step), result);
      return this.record('release', command);
    }
    this.releaseCount += 1;
    this.steps.set(this.key(command.sagaId, command.step), {
      status: 'DONE',
      ledgerTransactionId: uuid(9500 + this.releaseCount),
    });
    if (this.timeoutReleaseAfterCommit) {
      this.traceCall('release', command);
      return { status: 'UNKNOWN' };
    }
    return this.record('release', command);
  }

  async reverseSettle(command: LedgerStepCommand): Promise<LedgerStepResult> {
    this.traceCall('reverse', command);
    const existing = this.steps.get(this.key(command.sagaId, command.step));
    if (existing) return existing;
    const result: LedgerStepResult = { status: 'DONE', ledgerTransactionId: uuid(9900) };
    this.steps.set(this.key(command.sagaId, command.step), result);
    return result;
  }

  async readStep(sagaId: string, step: string): Promise<LedgerStepResult | null> {
    return this.steps.get(this.key(sagaId, step)) ?? null;
  }
}

// ------------------------------------------------------------ cross ports

export class FakeBillerCatalogPort extends BillerCatalogPort {
  readonly services = new Map<string, BillerServiceDescriptor>();

  add(service: Partial<BillerServiceDescriptor> & { serviceId: string }): BillerServiceDescriptor {
    const descriptor: BillerServiceDescriptor = {
      billerId: uuid(10),
      billerCode: 'ELECTRO',
      serviceCode: 'PREPAID',
      enabled: true,
      batchOnly: false,
      fields: [{ fieldName: 'meter', regex: '^[A-Z0-9-]+$', required: true }],
      ...service,
    };
    this.services.set(descriptor.serviceId, descriptor);
    return descriptor;
  }

  async getService(_billerId: string, serviceId: string) {
    return this.services.get(serviceId) ?? null;
  }
  async getServiceById(serviceId: string) {
    return this.services.get(serviceId) ?? null;
  }
}

export class FakeBillerIntegrationPort extends BillerIntegrationPort {
  readonly trace?: string[];
  readonly inquiryCalls: Array<{ billerId: string; serviceId: string; fields: FieldValue[] }> = [];
  readonly payCalls: BillerPayInput[] = [];
  readonly queryCalls: string[] = [];
  inquiryResult: BillerInquiryResult = { amountEgp: '100.00', reference: 'B-1' };
  inquiryError?: Error;
  paymentResult: BillerPaymentResult = { outcome: 'SUCCESS', reference: 'B-1' };
  queryResult?: BillerPaymentResult;
  queryError?: Error;
  payError?: Error;
  dispatchableError?: Error;
  onPay?: (input: BillerPayInput) => Promise<void> | void;

  constructor(trace?: string[]) {
    super();
    this.trace = trace;
  }

  async inquire(billerId: string, serviceId: string, fields: FieldValue[]) {
    this.inquiryCalls.push({ billerId, serviceId, fields });
    if (this.inquiryError) throw this.inquiryError;
    return this.inquiryResult;
  }
  async assertDispatchable() {
    if (this.dispatchableError) throw this.dispatchableError;
  }
  async pay(input: BillerPayInput) {
    this.trace?.push('biller:pay');
    this.payCalls.push(input);
    await this.onPay?.(input);
    if (this.payError) throw this.payError;
    return this.paymentResult;
  }
  async queryStatus(paymentRef: string) {
    this.queryCalls.push(paymentRef);
    if (this.queryError) throw this.queryError;
    return this.queryResult ?? this.paymentResult;
  }
}

export class FakeFraudCheckPort extends FraudCheckPort {
  decision: FraudDecision = { allowed: true };
  readonly contexts: PaymentContext[] = [];
  async check(context: PaymentContext) {
    this.contexts.push(context);
    return this.decision;
  }
}

export class FakeWalletLookupPort extends WalletLookupPort {
  readonly walletId = uuid(20);
  async walletFor(_customerId: string) {
    return this.walletId;
  }
}

export class FakeManualBlockPort extends ManualBlockPort {
  blocked = false;
  async isBlocked() {
    return this.blocked;
  }
}

export class FakeVelocityBlockPort extends VelocityBlockPort {
  blocked = false;
  async isBlocked() {
    return this.blocked;
  }
}

export class MemorySagaRepository extends SagaRepository {
  readonly sagas = new Map<string, SagaRecord>();
  private nextId = 0;

  private key(sagaType: string, paymentRef: string) {
    return `${sagaType}:${paymentRef}`;
  }

  async start(sagaType: string, paymentRef: string, steps: SagaStepDefinition[]) {
    const existing = this.sagas.get(this.key(sagaType, paymentRef));
    if (existing) return existing;
    const saga: SagaRecord = {
      sagaId: uuid(10_000 + ++this.nextId),
      sagaType,
      paymentRef,
      status: 'STARTED',
      steps: steps.map((step) => ({ step: step.step, status: 'PENDING' })),
    };
    this.sagas.set(this.key(sagaType, paymentRef), saga);
    return saga;
  }
  async find(sagaType: string, paymentRef: string) {
    return this.sagas.get(this.key(sagaType, paymentRef)) ?? null;
  }
  async findById(sagaId: string) {
    return [...this.sagas.values()].find((row) => row.sagaId === sagaId) ?? null;
  }
  async setStatus(sagaId: string, status: SagaStatus) {
    this.byId(sagaId).status = status;
  }
  async startStep(sagaId: string, step: string) {
    this.step(sagaId, step).status = 'RUNNING';
  }
  async completeStep(sagaId: string, step: string) {
    this.step(sagaId, step).status = 'DONE';
  }
  async failStep(sagaId: string, step: string) {
    this.step(sagaId, step).status = 'FAILED';
  }
  async completeCompensation(sagaId: string, step: string) {
    this.step(sagaId, step).status = 'COMPENSATED';
  }
  private byId(sagaId: string) {
    const saga = [...this.sagas.values()].find((row) => row.sagaId === sagaId);
    if (!saga) throw new Error(`saga ${sagaId} not found`);
    return saga;
  }
  private step(sagaId: string, step: string) {
    const row = this.byId(sagaId).steps.find((entry) => entry.step === step);
    if (!row) throw new Error(`step ${step} not found`);
    return row;
  }
}

export class MemoryProcessedEventRepository extends ProcessedEventRepository {
  readonly rows = new Set<string>();

  private key(eventId: string, consumer: string) {
    return `${eventId}|${consumer}`;
  }

  async claim(eventId: string, consumer: string, transaction?: PaymentTransaction) {
    const key = this.key(eventId, consumer);
    if (this.rows.has(key)) return false;
    bufferOrApply(transaction, () => this.rows.add(key));
    return true;
  }

  async isProcessed(eventId: string, consumer: string) {
    return this.rows.has(this.key(eventId, consumer));
  }
}

// ---------------------------------------------------------------- builder

export function buildS3(options: { now?: Date; trace?: string[] } = {}) {
  const quoteRows = new MemoryQuoteRepository();
  const feeRules = new MemoryFeeRuleRepository();
  const promotions = new MemoryPromotionRepository();
  const commissions = new MemoryAgentCommissionRepository();
  const idempotencyRows = new MemoryIdempotencyRecordRepository();
  const payments = new MemoryPaymentRepository();
  const history = new MemoryPaymentStateHistoryRepository();
  const retries = new MemoryPaymentRetryRepository();
  const refunds = new MemoryRefundRecordRepository();
  const refundRequests = new MemoryRefundRequestRepository();
  const audit = new MemoryAuditPort();
  const outbox = new MemoryOutboxPort();
  const unitOfWork = new MemoryUnitOfWork();
  const ledger = new MemoryLedgerPort(options.trace);
  const catalog = new FakeBillerCatalogPort();
  const biller = new FakeBillerIntegrationPort(options.trace);
  const fraud = new FakeFraudCheckPort();
  const wallets = new FakeWalletLookupPort();
  const manual = new FakeManualBlockPort();
  const velocity = new FakeVelocityBlockPort();
  const sagas = new MemorySagaRepository();

  const actors = new MemoryActorContextPort();
  const stateMachine = new PaymentStateMachine();
  const idempotency = new IdempotencyStore(idempotencyRows);
  const versions = new FeeRuleVersioningService(feeRules, audit, idempotency, unitOfWork);
  const analytics = new PaymentAnalyticsProjector(commissions, outbox);
  const transactions = new PaymentTransactionManager(
    unitOfWork,
    payments,
    history,
    quoteRows,
    stateMachine,
    idempotency,
    audit,
    outbox,
    analytics,
  );
  const fees = new FeesCommissionsService(
    quoteRows,
    new FeeCalculator(
      feeRules,
      new PromotionPolicy(promotions),
      new RoundingPolicy(),
      new FlatFeeStrategy(),
      new PercentWithFloorStrategy(),
      new TieredFeeStrategy(),
      new ZeroFeeStrategy(),
    ),
    new QuoteFactory(),
    new CommissionCalculator(),
    feeRules,
    promotions,
    versions,
    actors,
    audit,
    idempotency,
    unitOfWork,
  );

  const search = new PaymentSearchService(
    payments,
    history,
    refundRequests,
    refunds,
    new PaymentClosedPolicy(),
  );
  const sagaCoordinator = new SagaCoordinator(sagas);
  const calendar = new BusinessCalendar();
  const retryPolicy = new RetryPolicy();
  const funds = new PaymentFundsService(sagaCoordinator, sagas, ledger, fees, calendar);
  const completion = new RefundCompletionService(
    transactions,
    payments,
    refundRequests,
    refunds,
    commissions,
    idempotency,
    outbox,
  );
  const resume = new MemoryRefundResumePort();
  const service = new PaymentsService(
    quoteRows,
    payments,
    retries,
    commissions,
    idempotency,
    transactions,
    new PaymentReferenceGenerator(),
    new PaymentBlockPolicy(manual, velocity),
    sagaCoordinator,
    calendar,
    retryPolicy,
    fees,
    catalog,
    biller,
    fraud,
    ledger,
    wallets,
    refunds,
    refundRequests,
    resume,
    outbox,
    audit,
    sagas,
    completion,
    unitOfWork,
    search,
    funds,
  );

  const processedEvents = new MemoryProcessedEventRepository();
  const escalation = new EscalationService(audit, new OutboxEscalationNotifier(outbox), unitOfWork);
  const query = new BillerPaymentQueryAdapter(biller);
  const results = new PaymentResultAdapter(
    payments,
    transactions,
    funds,
    retries,
    processedEvents,
    escalation,
    calendar,
    service,
  );

  const resolver = new UnknownResolutionService(
    payments,
    retries,
    query,
    results,
    escalation,
    retryPolicy,
    calendar,
    catalog,
    transactions,
    idempotency,
    funds,
    service,
  );

  return {
    service,
    funds,
    processedEvents,
    escalation,
    query,
    results,
    resolver,
    search,
    quoteRows,
    feeRules,
    promotions,
    commissions,
    idempotencyRows,
    idempotency,
    payments,
    history,
    retries,
    refunds,
    refundRequests,
    resume,
    completion,
    audit,
    outbox,
    unitOfWork,
    ledger,
    catalog,
    biller,
    fraud,
    wallets,
    manual,
    velocity,
    sagas,
    sagaCoordinator,
    fees,
    actors,
    versions,
  };
}

export function commissionOf(fee: Money): Money {
  return FeeMath.multiplyBps(fee, 4000);
}
