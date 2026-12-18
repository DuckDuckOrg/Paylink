import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { ActorType, Payment, PaymentActorType, PaymentState, Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';
import { CommissionCalculator } from '../fees-commissions/commission-calculator.service';
import { FeeRuleRepository } from '../fees-commissions/repositories/fee-rule.repository';
import { QuoteRepository } from '../fees-commissions/repositories/quote.repository';
import { BusinessCalendar } from './business-calendar.service';
import type { PayRequestDto } from './dto/payments.dto';
import {
  PAY_BILL_ENDPOINT,
  hashPayRequestPayload,
  replayOrThrow,
  requirePaymentIdempotencyKey,
} from './idempotency-store.service';
import { PaymentBlockPolicy } from './payment-block-policy.service';
import { PaymentReferenceGenerator } from './payment-reference-generator.service';
import {
  PaymentTransactionManager,
  type PaymentTxContext,
} from './payment-transaction-manager.service';
import {
  BillerCatalogPort,
  type CatalogFieldRule,
  type CatalogServiceDescriptor,
} from './ports/biller-catalog-port.port';
import { BillerIntegrationPort } from './ports/biller-integration-port.port';
import { FraudCheckPort } from './ports/fraud-check-port.port';
import { LedgerPort } from './ports/ledger-port.port';
import { RequeryScheduler } from './requery-scheduler.service';
import { SagaRepository } from './repositories/saga.repository';
import { SagaCoordinator } from './saga-coordinator.service';

export interface PaymentActor {
  actorId?: string;
  actorType?: string;
  roles?: string[];
}

export interface PaymentView {
  paymentRef: string;
  customerId: string;
  agentId: string | null;
  walletId: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  feeEgp: string;
  totalEgp: string;
  state: PaymentState;
  stateVersion: number;
  actorType: PaymentActorType;
  actorId: string;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  refundDeadline: string | null;
  nextAction: string | null;
}

export interface PayBillRuntime {
  runTx<T>(work: (tx: PaymentTxContext) => Promise<T>): Promise<T>;
  catalog: BillerCatalogPort;
  integration: BillerIntegrationPort;
  feeRules: FeeRuleRepository;
  quotes: QuoteRepository;
  ledger: LedgerPort;
  fraud: FraudCheckPort;
  blockPolicy: PaymentBlockPolicy;
  commissionCalculator: CommissionCalculator;
  sagaCoordinator: SagaCoordinator;
  referenceGenerator: PaymentReferenceGenerator;
  requeryScheduler: RequeryScheduler;
  businessCalendar: BusinessCalendar;
}

const AUDIT_RETENTION_YEARS = 7;
const IDEMPOTENCY_RETENTION_DAYS = 90;

const money = (value: { toString(): string } | string): string =>
  Money.from(typeof value === 'string' ? value : value.toString()).amount;

const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * 86_400_000);

const addYears = (date: Date, years: number): Date => {
  const result = new Date(date);
  result.setFullYear(result.getFullYear() + years);
  return result;
};

const nextActionFor = (state: PaymentState): string | null => {
  switch (state) {
    case 'UNKNOWN':
      return 'Await re-query; funds remain held.';
    case 'PENDINGBATCH':
      return 'Queued for NetCo daily batch; funds remain held.';
    case 'SENTTOBILLER':
      return 'Await biller callback; funds remain held.';
    default:
      return null;
  }
};

export function toPaymentView(
  payment: Payment,
  nextAction = nextActionFor(payment.state),
): PaymentView {
  return {
    paymentRef: payment.paymentRef,
    customerId: payment.customerId,
    agentId: payment.agentId ?? null,
    walletId: payment.walletId,
    billerId: payment.billerId,
    serviceId: payment.serviceId,
    amountEgp: money(payment.amountEgp),
    feeEgp: money(payment.feeEgp),
    totalEgp: money(payment.totalEgp),
    state: payment.state,
    stateVersion: payment.stateVersion,
    actorType: payment.actorType,
    actorId: payment.actorId,
    rejectionReason: payment.rejectionReason ?? null,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
    completedAt: payment.completedAt ? payment.completedAt.toISOString() : null,
    refundDeadline: payment.refundDeadline ? payment.refundDeadline.toISOString() : null,
    nextAction,
  };
}

@Injectable()
export class PayBillDependencies implements PayBillRuntime {
  constructor(
    private readonly txManager: PaymentTransactionManager,
    readonly catalog: BillerCatalogPort,
    readonly integration: BillerIntegrationPort,
    readonly feeRules: FeeRuleRepository,
    readonly quotes: QuoteRepository,
    readonly ledger: LedgerPort,
    readonly fraud: FraudCheckPort,
    readonly blockPolicy: PaymentBlockPolicy,
    readonly commissionCalculator: CommissionCalculator,
    readonly sagaCoordinator: SagaCoordinator,
    readonly referenceGenerator: PaymentReferenceGenerator,
    readonly requeryScheduler: RequeryScheduler,
    readonly businessCalendar: BusinessCalendar,
  ) {}

  runTx<T>(work: (tx: PaymentTxContext) => Promise<T>): Promise<T> {
    return this.txManager.run(work);
  }
}

export function createTestPayBillRuntime(input: {
  tx: PaymentTxContext;
  catalog: BillerCatalogPort;
  integration: BillerIntegrationPort;
  feeRules: FeeRuleRepository;
  quotes: QuoteRepository;
  ledger: LedgerPort;
  fraud: FraudCheckPort;
  manualBlock: ConstructorParameters<typeof PaymentBlockPolicy>[0];
  velocityBlock: ConstructorParameters<typeof PaymentBlockPolicy>[1];
  commissionCalculator: CommissionCalculator;
  sagaRepo: SagaRepository;
}): PayBillRuntime {
  const calendar = new BusinessCalendar();
  return {
    runTx: (work) => work(input.tx),
    catalog: input.catalog,
    integration: input.integration,
    feeRules: input.feeRules,
    quotes: input.quotes,
    ledger: input.ledger,
    fraud: input.fraud,
    blockPolicy: new PaymentBlockPolicy(input.manualBlock, input.velocityBlock),
    commissionCalculator: input.commissionCalculator,
    sagaCoordinator: new SagaCoordinator(input.sagaRepo),
    referenceGenerator: new PaymentReferenceGenerator(),
    requeryScheduler: new RequeryScheduler(
      {
        maxAttempts: () => 3,
        delayMsForAttempt: (n: number) => [60_000, 300_000, 900_000][n - 1] ?? null,
        nextDueAt: (n: number, from = new Date()) =>
          new Date(from.getTime() + ([60_000, 300_000, 900_000][n - 1] ?? 60_000)),
      } as never,
      calendar,
    ),
    businessCalendar: calendar,
  };
}

export async function executePayBill(
  runtime: PayBillRuntime,
  request: PayRequestDto,
  idempotencyKeyHeader: string | undefined,
  actor: PaymentActor,
): Promise<PaymentView> {
  const idempotencyKey = requirePaymentIdempotencyKey(idempotencyKeyHeader);
  if (
    !actor.actorId ||
    !isUUID(actor.actorId) ||
    (actor.actorType !== 'CUSTOMER' && actor.actorType !== 'AGENT')
  ) {
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'Only customers and agents may initiate bill payments.',
    });
  }

  const actorType: PaymentActorType = actor.actorType;
  const actorId = actor.actorId;
  const customerId = actorType === 'AGENT' ? request.customerId : actorId;
  const agentId = actorType === 'AGENT' ? actorId : null;

  if (!customerId || !isUUID(customerId)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'customerId is required for agent-assisted payments.',
    });
  }

  const now = new Date();
  const payloadHash = hashPayRequestPayload({
    quoteId: request.quoteId,
    billerFields: [...request.billerFields].sort((a, b) => a.fieldName.localeCompare(b.fieldName)),
    customerId,
  });

  const claimOutcome = await runtime.runTx(async (tx) => {
    const claim = await tx.claimIdempotency({
      idempotencyId: randomUUID(),
      actorType: actorType as ActorType,
      actorId,
      endpoint: PAY_BILL_ENDPOINT,
      idempotencyKey,
      payloadHash,
      responseSnapshot: null,
      responseStatus: null,
      status: 'IN_FLIGHT',
      paymentRef: null,
      startedAt: now,
      completedAt: null,
      retentionUntil: addDays(now, IDEMPOTENCY_RETENTION_DAYS),
    });
    if (!claim.claimed) {
      if (!claim.payloadHashMatches) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'Idempotency-Key reused with a different payload.',
        });
      }
      if (claim.record.status === 'COMPLETED') {
        return { replayed: replayOrThrow(claim.record) as PaymentView };
      }
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'An identical payment request is still in flight.',
      });
    }
    return { replayed: null };
  });

  if (claimOutcome.replayed) {
    return claimOutcome.replayed;
  }

  const failBeforePayment = async (error: HttpException, status: number, code: string) => {
    await runtime.runTx(async (tx) => {
      await tx.completeIdempotency({
        actorType: actorType as ActorType,
        actorId,
        endpoint: PAY_BILL_ENDPOINT,
        idempotencyKey,
        responseStatus: status,
        responseSnapshot: { code, message: error.message } as Prisma.InputJsonValue,
        completedAt: new Date(),
      });
    });
    throw error;
  };

  const quote = await runtime.quotes.findById(request.quoteId);
  if (!quote) {
    await failBeforePayment(
      new NotFoundException({ code: 'NOT_FOUND', message: 'Quote not found.' }),
      404,
      'NOT_FOUND',
    );
  }
  if (quote!.customerId !== customerId) {
    await failBeforePayment(
      new ForbiddenException({ code: 'FORBIDDEN', message: 'Quote belongs to another customer.' }),
      403,
      'FORBIDDEN',
    );
  }
  if (quote!.consumedAt) {
    await failBeforePayment(
      new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'Quote has already been consumed.',
      }),
      409,
      'STATE_CONFLICT',
    );
  }

  const feeRule = await runtime.feeRules.findById(quote!.feeRuleId);
  if (!feeRule) {
    await failBeforePayment(
      new NotFoundException({ code: 'NOT_FOUND', message: 'Fee rule not found for quote.' }),
      404,
      'NOT_FOUND',
    );
  }
  const billerId = feeRule!.billerId;
  const serviceId = quote!.billerServiceId;

  const walletContext = await runtime.ledger.getWalletContext(customerId);
  if (!walletContext) {
    await failBeforePayment(
      new NotFoundException({ code: 'NOT_FOUND', message: 'Customer wallet not found.' }),
      404,
      'NOT_FOUND',
    );
  }

  const amountEgp = money(quote!.amountEgp);
  const feeEgp = money(quote!.feeEgp);
  const totalEgp = money(quote!.totalEgp);
  const paymentRef = runtime.referenceGenerator.generate(now);

  // T1: Accept payment in INITIATED + consume quote + history + audit + outbox.
  let current = await runtime.runTx(async (tx) => {
    const consumed = await tx.consumeQuote(quote!.quoteId, now);
    if (!consumed) {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'Quote was already consumed.',
      });
    }
    const created = await tx.createPayment({
      paymentRef,
      customerId,
      agentId,
      walletId: walletContext!.walletId,
      quoteId: quote!.quoteId,
      billerId,
      serviceId,
      amountEgp,
      feeEgp,
      totalEgp,
      currency: 'EGP',
      state: 'INITIATED',
      stateVersion: 0,
      actorType,
      actorId,
      rejectionReason: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      refundDeadline: null,
    });
    await tx.appendHistory({
      historyId: randomUUID(),
      paymentRef,
      fromState: null,
      toState: 'INITIATED',
      transitionEvent: 'PAYMENT_ACCEPTED',
      expectedStateVersion: 0,
      actorType,
      actorId,
      reason: null,
      occurredAt: now,
    });
    await tx.appendAudit({
      auditId: randomUUID(),
      actorType: actorType as ActorType,
      actorId,
      actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
      action: 'PAYMENT_INITIATED',
      entityType: 'Payment',
      entityId: paymentRef,
      paymentRef,
      reason: null,
      occurredAt: now,
      retentionUntil: addYears(now, AUDIT_RETENTION_YEARS),
    });
    await tx.appendOutbox({
      eventType: 'payment.initiated',
      aggregateType: 'Payment',
      aggregateId: paymentRef,
      payload: {
        paymentRef,
        customerId,
        agentId,
        billerId,
        serviceId,
        amountEgp,
        feeEgp,
        totalEgp,
      },
      occurredAt: now,
    });
    return created;
  });

  const rejectT3 = async (code: string, message: string): Promise<never> => {
    const rejectedAt = new Date();
    await runtime.runTx(async (tx) => {
      current = await tx.transitionPayment({
        paymentRef,
        expectedState: 'INITIATED',
        expectedStateVersion: current.stateVersion,
        toState: 'REJECTED',
        rejectionReason: message.slice(0, 255),
        occurredAt: rejectedAt,
      });
      await tx.appendHistory({
        historyId: randomUUID(),
        paymentRef,
        fromState: 'INITIATED',
        toState: 'REJECTED',
        transitionEvent: 'CHECK_FAILED',
        expectedStateVersion: current.stateVersion - 1,
        actorType,
        actorId,
        reason: code,
        occurredAt: rejectedAt,
      });
      await tx.appendAudit({
        auditId: randomUUID(),
        actorType: actorType as ActorType,
        actorId,
        actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
        action: 'PAYMENT_REJECTED',
        entityType: 'Payment',
        entityId: paymentRef,
        paymentRef,
        reason: `${code}: ${message}`.slice(0, 255),
        occurredAt: rejectedAt,
        retentionUntil: addYears(rejectedAt, AUDIT_RETENTION_YEARS),
      });
      await tx.appendOutbox({
        eventType: 'payment.rejected',
        aggregateType: 'Payment',
        aggregateId: paymentRef,
        payload: { paymentRef, customerId, billerId, state: 'REJECTED', code, reason: message },
        occurredAt: rejectedAt,
      });
      await tx.completeIdempotency({
        actorType: actorType as ActorType,
        actorId,
        endpoint: PAY_BILL_ENDPOINT,
        idempotencyKey,
        responseStatus: 422,
        responseSnapshot: { code, message },
        paymentRef,
        completedAt: rejectedAt,
      });
    });
    throw new UnprocessableEntityException({ code, message });
  };

  // T3 checks before any hold moves funds.
  if (now >= quote!.expiresAt) {
    return rejectT3('QUOTE_EXPIRED', 'Quote has expired; please inquire again.');
  }

  const descriptor: CatalogServiceDescriptor | null = await runtime.catalog.getService(
    billerId,
    serviceId,
  );
  if (!descriptor || !descriptor.billerEnabled || !descriptor.serviceEnabled) {
    return rejectT3('BILLER_DISABLED', 'Biller or service is disabled.');
  }

  const fieldError = validateFields(descriptor.inputFields, request.billerFields);
  if (fieldError) {
    return rejectT3('INVALID_FIELD_VALUE', fieldError);
  }
  const fieldsHash = createHash('sha256')
    .update(
      JSON.stringify({
        billerId,
        serviceId,
        amountEgp,
        fields: [...request.billerFields].sort((a, b) => a.fieldName.localeCompare(b.fieldName)),
      }),
    )
    .digest('hex');
  if (fieldsHash !== quote!.payloadHash) {
    return rejectT3('INVALID_FIELD_VALUE', 'Biller fields do not match the quoted inquiry.');
  }

  try {
    await runtime.blockPolicy.assertNotBlocked({
      subjectType: 'CUSTOMER',
      subjectId: customerId,
      attemptId: paymentRef,
    });
    if (agentId) {
      await runtime.blockPolicy.assertNotBlocked({
        subjectType: 'AGENT',
        subjectId: agentId,
        attemptId: paymentRef,
      });
    }
  } catch (error) {
    const detail = extractErrorMessage(error, 'Account is blocked.');
    return rejectT3('ACCOUNT_BLOCKED', detail);
  }

  if (walletContext!.accountStatus === 'BLOCKED' || walletContext!.walletStatus === 'FROZEN') {
    return rejectT3('ACCOUNT_BLOCKED', 'Customer account or wallet is blocked.');
  }

  const limitDecision = await runtime.fraud.reserveAllowance({
    customerId,
    verificationTier: walletContext!.verificationTier,
    amountEgp,
    totalEgp,
    paymentRef,
    occurredAt: now.toISOString(),
  });
  if (!limitDecision.allowed) {
    return rejectT3(
      limitDecision.code ?? 'PAYMENT_LIMIT_EXCEEDED',
      limitDecision.reason ?? 'Payment limit exceeded.',
    );
  }

  // T2: Place hold in S2 (saga step with named compensation).
  const saga = await runtime.sagaCoordinator
    .run({
      sagaType: 'PAYMENT',
      paymentRef,
      steps: [
        {
          step: 'HOLD_FUNDS',
          compensation: 'RELEASE_HOLD',
          execute: async (ctx) => {
            await runtime.ledger.placeHold({
              sagaId: ctx.sagaId,
              step: ctx.step,
              paymentRef,
              walletId: walletContext!.walletId,
              amountEgp: totalEgp,
              actorType,
              actorId,
              reason: 'payment_hold',
            });
            return 'DONE';
          },
          compensate: async (ctx) => {
            await runtime.ledger.releaseHold({
              sagaId: ctx.sagaId,
              step: ctx.step,
              paymentRef,
              refundId: randomUUID(),
              reason: 'saga_compensation',
              actorType,
              actorId,
            });
          },
        },
      ],
    })
    .catch(() => null);

  if (!saga || saga.status !== 'COMPLETED') {
    await runtime.fraud.releaseAllowance({
      customerId,
      businessDate: limitDecision.businessDate,
      totalEgp,
    });
    return rejectT3('INSUFFICIENT_FUNDS', 'Insufficient available funds or wallet hold failed.');
  }

  // Commit T2 (INITIATED -> FUNDSHELD) and T4 (FUNDSHELD -> SENTTOBILLER) before dispatch.
  const heldAt = new Date();
  current = await runtime.runTx(async (tx) => {
    const held = await tx.transitionPayment({
      paymentRef,
      expectedState: 'INITIATED',
      expectedStateVersion: current.stateVersion,
      toState: 'FUNDSHELD',
      occurredAt: heldAt,
    });
    await tx.appendHistory({
      historyId: randomUUID(),
      paymentRef,
      fromState: 'INITIATED',
      toState: 'FUNDSHELD',
      transitionEvent: 'CHECKS_PASSED',
      expectedStateVersion: held.stateVersion - 1,
      actorType,
      actorId,
      reason: null,
      occurredAt: heldAt,
    });
    await tx.appendAudit({
      auditId: randomUUID(),
      actorType: actorType as ActorType,
      actorId,
      actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
      action: 'FUNDS_HELD',
      entityType: 'Payment',
      entityId: paymentRef,
      paymentRef,
      reason: null,
      occurredAt: heldAt,
      retentionUntil: addYears(heldAt, AUDIT_RETENTION_YEARS),
    });

    const sent = await tx.transitionPayment({
      paymentRef,
      expectedState: 'FUNDSHELD',
      expectedStateVersion: held.stateVersion,
      toState: 'SENTTOBILLER',
      occurredAt: heldAt,
    });
    await tx.appendHistory({
      historyId: randomUUID(),
      paymentRef,
      fromState: 'FUNDSHELD',
      toState: 'SENTTOBILLER',
      transitionEvent: 'BILLER_DISPATCHED',
      expectedStateVersion: sent.stateVersion - 1,
      actorType,
      actorId,
      reason: null,
      occurredAt: heldAt,
    });
    return sent;
  });

  // Dispatch to biller via S5.
  const billerResult = await runtime.integration.pay({
    paymentRef,
    billerId,
    serviceId,
    amountEgp,
    fields: request.billerFields,
  });

  const finishedAt = new Date();

  if (billerResult.outcome === 'SUCCESS') {
    const commission = agentId
      ? runtime.commissionCalculator.calculate(feeEgp)
      : { baseFeeEgp: feeEgp, rateBps: 0, amountEgp: '0.00' };
    const settle = await runtime.ledger.settleHold({
      sagaId: saga.sagaId,
      step: 'SETTLE_HOLD',
      paymentRef,
      principalEgp: amountEgp,
      feeEgp,
      commissionEgp: commission.amountEgp,
      actorType,
      actorId,
    });
    const refundDeadline = runtime.businessCalendar.refundDeadline(finishedAt, 30);

    const view = await runtime.runTx(async (tx) => {
      const completed = await tx.transitionPayment({
        paymentRef,
        expectedState: 'SENTTOBILLER',
        expectedStateVersion: current.stateVersion,
        toState: 'COMPLETED',
        completedAt: finishedAt,
        refundDeadline,
        occurredAt: finishedAt,
      });
      await tx.appendHistory({
        historyId: randomUUID(),
        paymentRef,
        fromState: 'SENTTOBILLER',
        toState: 'COMPLETED',
        transitionEvent: 'BILLER_SUCCESS',
        expectedStateVersion: completed.stateVersion - 1,
        actorType,
        actorId,
        reason: billerResult.externalReference ?? null,
        occurredAt: finishedAt,
      });
      const audit = await tx.appendAudit({
        auditId: randomUUID(),
        actorType: actorType as ActorType,
        actorId,
        actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
        action: 'PAYMENT_COMPLETED',
        entityType: 'Payment',
        entityId: paymentRef,
        paymentRef,
        reason: billerResult.externalReference ?? null,
        occurredAt: finishedAt,
        retentionUntil: addYears(finishedAt, AUDIT_RETENTION_YEARS),
      });
      if (agentId && Number(commission.amountEgp) > 0) {
        await tx.createCommission({
          commissionId: randomUUID(),
          paymentRef,
          agentId,
          settlementId: settle.settlementId || null,
          ledgerTransactionId: settle.ledgerTransactionId || null,
          baseFeeEgp: commission.baseFeeEgp,
          rateBps: commission.rateBps,
          amountEgp: commission.amountEgp,
          status: 'ACCRUED',
          auditId: audit.auditId,
          accruedAt: finishedAt,
        });
      }
      await tx.appendOutbox({
        eventType: 'payment.completed',
        aggregateType: 'Payment',
        aggregateId: paymentRef,
        payload: {
          paymentRef,
          customerId,
          agentId,
          billerId,
          serviceId,
          amountEgp,
          feeEgp,
          totalEgp,
          commissionEgp: commission.amountEgp,
          state: 'COMPLETED',
          occurredAt: finishedAt.toISOString(),
        },
        occurredAt: finishedAt,
      });
      await tx.appendOutbox({
        eventType: 'payment.result',
        aggregateType: 'PaymentResult',
        aggregateId: paymentRef,
        payload: {
          paymentRef,
          customerId,
          state: 'COMPLETED',
          amountEgp,
          feeEgp,
          totalEgp,
        },
        occurredAt: finishedAt,
      });
      const resultView = toPaymentView(completed);
      await tx.completeIdempotency({
        actorType: actorType as ActorType,
        actorId,
        endpoint: PAY_BILL_ENDPOINT,
        idempotencyKey,
        responseStatus: 201,
        responseSnapshot: resultView as unknown as Prisma.InputJsonValue,
        paymentRef,
        completedAt: finishedAt,
      });
      return resultView;
    });
    return view;
  }

  if (billerResult.outcome === 'REFUSAL') {
    const refundId = randomUUID();
    const reason = billerResult.reason ?? 'BILLER_REFUSED';
    const released = await runtime.ledger.releaseHold({
      sagaId: saga.sagaId,
      step: 'RELEASE_HOLD',
      paymentRef,
      refundId,
      reason,
      actorType,
      actorId,
    });
    await runtime.fraud.releaseAllowance({
      customerId,
      businessDate: limitDecision.businessDate,
      totalEgp,
    });

    const view = await runtime.runTx(async (tx) => {
      const failed = await tx.transitionPayment({
        paymentRef,
        expectedState: 'SENTTOBILLER',
        expectedStateVersion: current.stateVersion,
        toState: 'FAILED',
        rejectionReason: reason.slice(0, 255),
        occurredAt: finishedAt,
      });
      await tx.appendHistory({
        historyId: randomUUID(),
        paymentRef,
        fromState: 'SENTTOBILLER',
        toState: 'FAILED',
        transitionEvent: 'BILLER_REFUSAL',
        expectedStateVersion: failed.stateVersion - 1,
        actorType,
        actorId,
        reason: reason.slice(0, 255),
        occurredAt: finishedAt,
      });
      const audit = await tx.appendAudit({
        auditId: randomUUID(),
        actorType: actorType as ActorType,
        actorId,
        actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
        action: 'PAYMENT_FAILED',
        entityType: 'Payment',
        entityId: paymentRef,
        paymentRef,
        reason: reason.slice(0, 255),
        occurredAt: finishedAt,
        retentionUntil: addYears(finishedAt, AUDIT_RETENTION_YEARS),
      });
      await tx.createRefundRecord({
        refundId,
        paymentRef,
        refundRequestId: null,
        refundType: 'HOLD_RELEASE',
        principalEgp: amountEgp,
        feeEgp,
        commissionEgp: '0.00',
        status: 'POSTED',
        ledgerTransactionId: released.ledgerTransactionId || null,
        auditId: audit.auditId,
        reason: reason.slice(0, 255),
      });
      await tx.appendOutbox({
        eventType: 'payment.failed',
        aggregateType: 'Payment',
        aggregateId: paymentRef,
        payload: { paymentRef, customerId, billerId, state: 'FAILED', reason },
        occurredAt: finishedAt,
      });
      await tx.appendOutbox({
        eventType: 'payment.result',
        aggregateType: 'PaymentResult',
        aggregateId: paymentRef,
        payload: { paymentRef, customerId, state: 'FAILED', reason, amountEgp, feeEgp, totalEgp },
        occurredAt: finishedAt,
      });
      const resultView = toPaymentView(failed);
      await tx.completeIdempotency({
        actorType: actorType as ActorType,
        actorId,
        endpoint: PAY_BILL_ENDPOINT,
        idempotencyKey,
        responseStatus: 201,
        responseSnapshot: resultView as unknown as Prisma.InputJsonValue,
        paymentRef,
        completedAt: finishedAt,
      });
      return resultView;
    });
    return view;
  }

  if (billerResult.outcome === 'ACCEPTED') {
    const view = await runtime.runTx(async (tx) => {
      await tx.appendOutbox({
        eventType: 'payment.dispatched',
        aggregateType: 'Payment',
        aggregateId: paymentRef,
        payload: {
          paymentRef,
          customerId,
          billerId,
          state: 'SENTTOBILLER',
          externalReference: billerResult.externalReference ?? null,
        },
        occurredAt: finishedAt,
      });
      const resultView = toPaymentView(current);
      await tx.completeIdempotency({
        actorType: actorType as ActorType,
        actorId,
        endpoint: PAY_BILL_ENDPOINT,
        idempotencyKey,
        responseStatus: 201,
        responseSnapshot: resultView as unknown as Prisma.InputJsonValue,
        paymentRef,
        completedAt: finishedAt,
      });
      return resultView;
    });
    return view;
  }

  if (billerResult.outcome === 'ENQUEUED') {
    const retryDraft = runtime.requeryScheduler.scheduleBatchPickup(paymentRef, finishedAt);
    const view = await runtime.runTx(async (tx) => {
      const pendingBatch = await tx.transitionPayment({
        paymentRef,
        expectedState: 'SENTTOBILLER',
        expectedStateVersion: current.stateVersion,
        toState: 'PENDINGBATCH',
        occurredAt: finishedAt,
      });
      await tx.appendHistory({
        historyId: randomUUID(),
        paymentRef,
        fromState: 'SENTTOBILLER',
        toState: 'PENDINGBATCH',
        transitionEvent: 'BATCH_ENQUEUED',
        expectedStateVersion: pendingBatch.stateVersion - 1,
        actorType,
        actorId,
        reason: null,
        occurredAt: finishedAt,
      });
      await tx.scheduleRetry(retryDraft);
      await tx.appendAudit({
        auditId: randomUUID(),
        actorType: actorType as ActorType,
        actorId,
        actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
        action: 'PAYMENT_PENDING_BATCH',
        entityType: 'Payment',
        entityId: paymentRef,
        paymentRef,
        reason: null,
        occurredAt: finishedAt,
        retentionUntil: addYears(finishedAt, AUDIT_RETENTION_YEARS),
      });
      await tx.appendOutbox({
        eventType: 'payment.pending_batch',
        aggregateType: 'Payment',
        aggregateId: paymentRef,
        payload: { paymentRef, customerId, billerId, state: 'PENDINGBATCH' },
        occurredAt: finishedAt,
      });
      const resultView = toPaymentView(pendingBatch);
      await tx.completeIdempotency({
        actorType: actorType as ActorType,
        actorId,
        endpoint: PAY_BILL_ENDPOINT,
        idempotencyKey,
        responseStatus: 201,
        responseSnapshot: resultView as unknown as Prisma.InputJsonValue,
        paymentRef,
        completedAt: finishedAt,
      });
      return resultView;
    });
    return view;
  }

  // TIMEOUT or ERROR after dispatch -> T7 (SENTTOBILLER -> UNKNOWN); hold stays active.
  const reason = billerResult.reason ?? 'Biller call timed out';
  const retryDraft = runtime.requeryScheduler.scheduleTimeoutRequery(paymentRef, finishedAt);
  const view = await runtime.runTx(async (tx) => {
    const unknown = await tx.transitionPayment({
      paymentRef,
      expectedState: 'SENTTOBILLER',
      expectedStateVersion: current.stateVersion,
      toState: 'UNKNOWN',
      rejectionReason: reason.slice(0, 255),
      occurredAt: finishedAt,
    });
    await tx.appendHistory({
      historyId: randomUUID(),
      paymentRef,
      fromState: 'SENTTOBILLER',
      toState: 'UNKNOWN',
      transitionEvent: 'BILLER_TIMEOUT',
      expectedStateVersion: unknown.stateVersion - 1,
      actorType,
      actorId,
      reason: reason.slice(0, 255),
      occurredAt: finishedAt,
    });
    await tx.scheduleRetry(retryDraft);
    await tx.appendAudit({
      auditId: randomUUID(),
      actorType: actorType as ActorType,
      actorId,
      actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
      action: 'PAYMENT_UNKNOWN',
      entityType: 'Payment',
      entityId: paymentRef,
      paymentRef,
      reason: reason.slice(0, 255),
      occurredAt: finishedAt,
      retentionUntil: addYears(finishedAt, AUDIT_RETENTION_YEARS),
    });
    await tx.appendOutbox({
      eventType: 'payment.unknown',
      aggregateType: 'Payment',
      aggregateId: paymentRef,
      payload: { paymentRef, customerId, billerId, state: 'UNKNOWN', reason },
      occurredAt: finishedAt,
    });
    const resultView = toPaymentView(unknown);
    await tx.completeIdempotency({
      actorType: actorType as ActorType,
      actorId,
      endpoint: PAY_BILL_ENDPOINT,
      idempotencyKey,
      responseStatus: 201,
      responseSnapshot: resultView as unknown as Prisma.InputJsonValue,
      paymentRef,
      completedAt: finishedAt,
    });
    return resultView;
  });
  return view;
}

function validateFields(
  rules: CatalogFieldRule[],
  submitted: Array<{ fieldName: string; value: string }>,
): string | null {
  const byName = new Map(submitted.map((item) => [item.fieldName, item.value]));
  for (const rule of rules) {
    const value = byName.get(rule.fieldName);
    if (rule.required && (!value || value.trim().length === 0)) {
      return `Missing required field ${rule.fieldName}.`;
    }
    if (value === undefined) continue;
    if (rule.dataType === 'NUMBER' && !/^-?\d+(\.\d+)?$/.test(value)) {
      return `Field ${rule.fieldName} must be numeric.`;
    }
    if (rule.dataType === 'PHONE' && !/^\+?0?\d{8,15}$/.test(value)) {
      return `Field ${rule.fieldName} must be a valid phone number.`;
    }
    if (rule.validationRegex && !new RegExp(rule.validationRegex).test(value)) {
      return `Field ${rule.fieldName} failed format validation.`;
    }
  }
  return null;
}

function extractErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof HttpException) {
    const res = error.getResponse();
    if (typeof res === 'object' && res !== null) {
      const obj = res as Record<string, unknown>;
      if (typeof obj.detail === 'string') return obj.detail;
      if (typeof obj.message === 'string') return obj.message;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : fallback;
}
