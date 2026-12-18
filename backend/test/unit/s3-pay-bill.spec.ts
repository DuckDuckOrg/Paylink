import { jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { createTestPayBillRuntime } from '../../apps/s3-payment-orchestration/src/payments/pay-bill.service';
import { FeeCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-calculator.service';
import { FlatFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/flat-fee-strategy.service';
import { PercentWithFloorStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/percent-with-floor-strategy.service';
import { TieredFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/tiered-fee-strategy.service';
import { ZeroFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/zero-fee-strategy.service';
import { PromotionPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/promotion-policy.service';
import { RoundingPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/rounding-policy.service';
import { QuoteFactory } from '../../apps/s3-payment-orchestration/src/fees-commissions/quote-factory.service';
import { CommissionCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/commission-calculator.service';

const BILLER_ID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
const SERVICE_ID = '4f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e22';
const QUOTE_ID = '5f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e33';
const FEE_RULE_ID = '6f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e44';
const CUSTOMER_ID = '00000000-0000-4000-8000-000000000001';
const AGENT_ID = '00000000-0000-4000-8000-000000000002';
const WALLET_ID = '7f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e55';

const fields = [{ fieldName: 'meterNumber', value: 'M-123' }];

const buildCalculator = () => {
  const rounding = new RoundingPolicy();
  return {
    rounding,
    quoteFactory: new QuoteFactory(
      new FeeCalculator(
        new FlatFeeStrategy(),
        new PercentWithFloorStrategy(rounding),
        new TieredFeeStrategy(),
        new ZeroFeeStrategy(),
        new PromotionPolicy(),
      ),
    ),
    commissionCalculator: new CommissionCalculator(rounding),
  };
};

describe('S3-PAY-03 - payBill', () => {
  const makeHarness = (
    overrides: {
      settlementCycle?: 'REAL_TIME' | 'BATCH';
      expiresAt?: Date;
      consumedAt?: Date | null;
      payOutcome?: {
        outcome: 'SUCCESS' | 'REFUSAL' | 'TIMEOUT' | 'ACCEPTED' | 'ENQUEUED' | 'ERROR';
        externalReference?: string;
        reason?: string;
      };
      manualBlocked?: boolean;
      velocityBlocked?: boolean;
      limitAllowed?: boolean;
      insufficientFunds?: boolean;
    } = {},
  ) => {
    const { quoteFactory, commissionCalculator } = buildCalculator();
    const rule = {
      feeRuleId: FEE_RULE_ID,
      billerId: BILLER_ID,
      version: 1,
      formulaType: 'FLAT' as const,
      flatAmountEgp: '2.50',
      rateBps: null,
      minFeeEgp: null,
      maxFeeEgp: null,
      tierThresholdEgp: null,
      effectiveFrom: new Date('2026-12-01T00:00:00Z'),
      effectiveTo: null,
      createdByStaffId: 'staff-1',
    };
    const draft = quoteFactory.build({
      customerId: CUSTOMER_ID,
      billerId: BILLER_ID,
      serviceId: SERVICE_ID,
      amountEgp: '350.00',
      rule,
      promotion: null,
      fields,
      now: new Date(),
    });
    const quoteRecord = {
      quoteId: QUOTE_ID,
      ...draft,
      expiresAt: overrides.expiresAt ?? new Date(Date.now() + 5 * 60_000),
      createdAt: new Date(),
      consumedAt: overrides.consumedAt ?? null,
    };

    const payments = new Map<string, Record<string, unknown>>();
    const history: Array<Record<string, unknown>> = [];
    const retries: Array<Record<string, unknown>> = [];
    const audits: Array<Record<string, unknown>> = [];
    const outboxEvents: Array<Record<string, unknown>> = [];
    const commissions: Array<Record<string, unknown>> = [];
    const refundRecords: Array<Record<string, unknown>> = [];
    const idempotencyRows = new Map<string, Record<string, unknown>>();
    const sagas = new Map<string, Record<string, unknown>>();

    const paymentRepo = {
      findByRef: jest.fn(async (ref: string) => payments.get(ref) ?? null),
      save: jest.fn(async (p: Record<string, unknown>) => {
        payments.set(String(p.paymentRef), p);
        return p;
      }),
    };
    const catalog = {
      getService: jest.fn(async () => ({
        billerId: BILLER_ID,
        billerCode: overrides.settlementCycle === 'BATCH' ? 'NETCO' : 'ELECTROCO',
        billerEnabled: true,
        settlementCycle: overrides.settlementCycle ?? 'REAL_TIME',
        serviceId: SERVICE_ID,
        serviceEnabled: true,
        inputFields: [
          {
            fieldName: 'meterNumber',
            dataType: 'STRING',
            required: true,
            validationRegex: '^M-[0-9]+$',
            displayOrder: 1,
          },
        ],
      })),
    };
    const integration = {
      pay: jest.fn(
        async () =>
          overrides.payOutcome ?? {
            outcome: 'SUCCESS',
            externalReference: 'ELC-EXT-1',
          },
      ),
    };
    const feeRules = {
      findById: jest.fn(async () => rule),
    };
    const promotions = {};
    const quotes = {
      findById: jest.fn(async (id: string) => (id === QUOTE_ID ? quoteRecord : null)),
      consume: jest.fn(async (id: string, at: Date) => {
        if (quoteRecord.consumedAt) return false;
        quoteRecord.consumedAt = at;
        return true;
      }),
    };
    const ledger = {
      getWalletContext: jest.fn(async () => ({
        customerId: CUSTOMER_ID,
        walletId: WALLET_ID,
        verificationTier: 'BASIC',
        accountStatus: 'ACTIVE',
        walletStatus: 'ACTIVE',
      })),
      placeHold: jest.fn(async () => {
        if (overrides.insufficientFunds) {
          throw new UnprocessableEntityException({
            code: 'INSUFFICIENT_FUNDS',
            message: 'Insufficient available balance.',
          });
        }
        return {
          holdId: 'hold-1',
          walletId: WALLET_ID,
          ledgerTransactionId: 'lt-hold-1',
        };
      }),
      settleHold: jest.fn(async () => ({
        settlementId: 'settle-1',
        ledgerTransactionId: 'lt-settle-1',
      })),
      releaseHold: jest.fn(async () => ({
        releaseId: 'release-1',
        ledgerTransactionId: 'lt-release-1',
      })),
    };
    const fraud = {
      reserveAllowance: jest.fn(async () =>
        overrides.limitAllowed === false
          ? {
              allowed: false,
              code: 'PAYMENT_LIMIT_EXCEEDED',
              reason: 'Daily limit exceeded',
              businessDate: '2026-12-18',
            }
          : { allowed: true, businessDate: '2026-12-18', limitRuleId: 'lr-1' },
      ),
      releaseAllowance: jest.fn(async () => undefined),
    };
    const manualBlock = {
      isBlocked: jest.fn(async () => Boolean(overrides.manualBlocked)),
    };
    const velocityBlock = {
      isBlocked: jest.fn(async () => Boolean(overrides.velocityBlocked)),
    };

    const txContext = {
      claimIdempotency: jest.fn(async (input: Record<string, unknown>) => {
        const k = `${input.actorType}|${input.actorId}|${input.endpoint}|${input.idempotencyKey}`;
        const existing = idempotencyRows.get(k);
        if (!existing) {
          const row = {
            ...input,
            status: 'IN_FLIGHT',
            responseStatus: null,
            responseSnapshot: null,
            completedAt: null,
          };
          idempotencyRows.set(k, row);
          return { record: row, claimed: true, payloadHashMatches: true };
        }
        return {
          record: existing,
          claimed: false,
          payloadHashMatches: existing.payloadHash === input.payloadHash,
        };
      }),
      completeIdempotency: jest.fn(async (input: Record<string, unknown>) => {
        const k = `${input.actorType}|${input.actorId}|${input.endpoint}|${input.idempotencyKey}`;
        const existing = idempotencyRows.get(k);
        if (existing) {
          Object.assign(existing, {
            status: 'COMPLETED',
            responseStatus: input.responseStatus,
            responseSnapshot: input.responseSnapshot,
            paymentRef: input.paymentRef ?? existing.paymentRef,
            completedAt: input.completedAt,
          });
        }
      }),
      consumeQuote: quotes.consume,
      createPayment: jest.fn(async (p: Record<string, unknown>) => {
        payments.set(String(p.paymentRef), p);
        return p;
      }),
      transitionPayment: jest.fn(async (input: Record<string, unknown>) => {
        const existing = payments.get(String(input.paymentRef));
        if (
          !existing ||
          existing.state !== input.expectedState ||
          existing.stateVersion !== input.expectedStateVersion
        ) {
          throw new ConflictException({
            code: 'STATE_CONFLICT',
            message: 'Concurrent state change',
          });
        }
        const updated = {
          ...existing,
          state: input.toState,
          stateVersion: Number(existing.stateVersion) + 1,
          rejectionReason: input.rejectionReason ?? existing.rejectionReason ?? null,
          completedAt: input.completedAt ?? existing.completedAt ?? null,
          refundDeadline: input.refundDeadline ?? existing.refundDeadline ?? null,
          updatedAt: input.occurredAt,
        };
        payments.set(String(input.paymentRef), updated);
        return updated;
      }),
      appendHistory: jest.fn(async (h: Record<string, unknown>) => {
        history.push(h);
        return h;
      }),
      scheduleRetry: jest.fn(async (r: Record<string, unknown>) => {
        retries.push(r);
        return r;
      }),
      createRefundRecord: jest.fn(async (rr: Record<string, unknown>) => {
        refundRecords.push(rr);
        return rr;
      }),
      createCommission: jest.fn(async (c: Record<string, unknown>) => {
        commissions.push(c);
        return c;
      }),
      appendAudit: jest.fn(async (a: Record<string, unknown>) => {
        audits.push(a);
        return a;
      }),
      appendOutbox: jest.fn(async (o: Record<string, unknown>) => {
        outboxEvents.push(o);
        return o;
      }),
    };

    const sagaRepo = {
      start: jest.fn(
        async (
          sagaType: string,
          paymentRef: string,
          steps: Array<{ step: string; compensation?: string }>,
        ) => {
          const key = `${sagaType}:${paymentRef}`;
          let s = sagas.get(key);
          if (!s) {
            s = {
              sagaId: `saga-${sagas.size + 1}`,
              sagaType,
              paymentRef,
              status: 'STARTED',
              steps: steps.map((st) => ({ step: st.step, status: 'PENDING' })),
            };
            sagas.set(key, s);
          }
          return s;
        },
      ),
      find: jest.fn(
        async (sagaType: string, paymentRef: string) =>
          sagas.get(`${sagaType}:${paymentRef}`) ?? null,
      ),
      setStatus: jest.fn(async (sagaId: string, status: string) => {
        for (const s of sagas.values()) {
          if (s.sagaId === sagaId) s.status = status;
        }
      }),
      startStep: jest.fn(async () => undefined),
      completeStep: jest.fn(async () => undefined),
      failStep: jest.fn(async () => undefined),
      completeCompensation: jest.fn(async () => undefined),
    };

    const service = new PaymentsService(
      paymentRepo as never,
      catalog as never,
      integration as never,
      feeRules as never,
      promotions as never,
      quotes as never,
      quoteFactory,
      createTestPayBillRuntime({
        tx: txContext as never,
        catalog: catalog as never,
        integration: integration as never,
        feeRules: feeRules as never,
        quotes: quotes as never,
        ledger: ledger as never,
        fraud: fraud as never,
        manualBlock: manualBlock as never,
        velocityBlock: velocityBlock as never,
        commissionCalculator,
        sagaRepo: sagaRepo as never,
      }),
    );

    return {
      service,
      payments,
      history,
      retries,
      audits,
      outboxEvents,
      commissions,
      refundRecords,
      ledger,
      fraud,
      integration,
      velocityBlock,
    };
  };

  it('S3-PAY-03 - completes a live biller payment (T1->T2->T4->T5) and writes history, audit, and outbox', async () => {
    const h = makeHarness();

    const result = await h.service.payBill(
      { quoteId: QUOTE_ID, billerFields: fields },
      'idem-pay-0001',
      { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
    );

    expect(result).toMatchObject({
      customerId: CUSTOMER_ID,
      agentId: null,
      walletId: WALLET_ID,
      billerId: BILLER_ID,
      serviceId: SERVICE_ID,
      amountEgp: '350.00',
      feeEgp: '2.50',
      totalEgp: '352.50',
      state: 'COMPLETED',
    });
    expect(result.paymentRef).toMatch(/^PL-/);
    expect(result.refundDeadline).toBeTruthy();
    expect(h.ledger.placeHold).toHaveBeenCalledTimes(1);
    expect(h.ledger.settleHold).toHaveBeenCalledTimes(1);
    expect(h.history.map((x) => `${x.fromState}->${x.toState}`)).toEqual([
      'null->INITIATED',
      'INITIATED->FUNDSHELD',
      'FUNDSHELD->SENTTOBILLER',
      'SENTTOBILLER->COMPLETED',
    ]);
    expect(h.outboxEvents.some((e) => e.eventType === 'payment.completed')).toBe(true);
    expect(h.outboxEvents.some((e) => e.aggregateType === 'PaymentResult')).toBe(true);
    expect(h.audits.length).toBeGreaterThanOrEqual(2);
  });

  it('S3-PAY-03 - accrues 40% agent commission on completed agent-assisted payment', async () => {
    const h = makeHarness();

    const result = await h.service.payBill(
      { quoteId: QUOTE_ID, billerFields: fields, customerId: CUSTOMER_ID },
      'idem-pay-agent-1',
      { actorId: AGENT_ID, actorType: 'AGENT' },
    );

    expect(result.state).toBe('COMPLETED');
    expect(result.agentId).toBe(AGENT_ID);
    expect(h.ledger.settleHold).toHaveBeenCalledWith(
      expect.objectContaining({ commissionEgp: '1.00' }),
    );
    expect(h.commissions).toHaveLength(1);
    expect(h.commissions[0]).toMatchObject({
      agentId: AGENT_ID,
      baseFeeEgp: '2.50',
      rateBps: 4000,
      amountEgp: '1.00',
      status: 'ACCRUED',
    });
  });

  it('Hard Case 1 - replays stored response on duplicate Idempotency-Key without a second debit or biller call', async () => {
    const h = makeHarness();

    const first = await h.service.payBill(
      { quoteId: QUOTE_ID, billerFields: fields },
      'idem-pay-dup-1',
      { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
    );
    const second = await h.service.payBill(
      { quoteId: QUOTE_ID, billerFields: fields },
      'idem-pay-dup-1',
      { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
    );

    expect(second).toEqual(first);
    expect(h.ledger.placeHold).toHaveBeenCalledTimes(1);
    expect(h.ledger.settleHold).toHaveBeenCalledTimes(1);
    expect(h.integration.pay).toHaveBeenCalledTimes(1);
    expect(h.velocityBlock.isBlocked).toHaveBeenCalledTimes(1);
  });

  it('S3-PAY-03 - rejects reused Idempotency-Key with a different payload with 409 Conflict', async () => {
    const h = makeHarness();

    await h.service.payBill({ quoteId: QUOTE_ID, billerFields: fields }, 'idem-pay-reuse-1', {
      actorId: CUSTOMER_ID,
      actorType: 'CUSTOMER',
    });

    await expect(
      h.service.payBill(
        { quoteId: QUOTE_ID, billerFields: [{ fieldName: 'meterNumber', value: 'M-999' }] },
        'idem-pay-reuse-1',
        { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('S3-PAY-03 - rejects missing Idempotency-Key with 400 BadRequest and non-customer/agent with 403 Forbidden', async () => {
    const h = makeHarness();
    await expect(
      h.service.payBill({ quoteId: QUOTE_ID, billerFields: fields }, undefined, {
        actorId: CUSTOMER_ID,
        actorType: 'CUSTOMER',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      h.service.payBill({ quoteId: QUOTE_ID, billerFields: fields }, 'idem-pay-staff', {
        actorId: CUSTOMER_ID,
        actorType: 'STAFF',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S3-PAY-03 - rejects expired quote (T3 -> REJECTED) before placing any hold', async () => {
    const h = makeHarness({ expiresAt: new Date(Date.now() - 1000) });

    await expect(
      h.service.payBill({ quoteId: QUOTE_ID, billerFields: fields }, 'idem-pay-exp', {
        actorId: CUSTOMER_ID,
        actorType: 'CUSTOMER',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(h.ledger.placeHold).not.toHaveBeenCalled();
    expect([...h.payments.values()][0].state).toBe('REJECTED');
  });

  it('S3-PAY-03 - rejects blocked or velocity-blocked customer (T3 -> REJECTED) before hold', async () => {
    const h1 = makeHarness({ manualBlocked: true });
    await expect(
      h1.service.payBill({ quoteId: QUOTE_ID, billerFields: fields }, 'idem-pay-blk', {
        actorId: CUSTOMER_ID,
        actorType: 'CUSTOMER',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(h1.ledger.placeHold).not.toHaveBeenCalled();

    const h2 = makeHarness({ velocityBlocked: true });
    await expect(
      h2.service.payBill({ quoteId: QUOTE_ID, billerFields: fields }, 'idem-pay-vel', {
        actorId: CUSTOMER_ID,
        actorType: 'CUSTOMER',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(h2.ledger.placeHold).not.toHaveBeenCalled();
  });

  it('S3-PAY-03 - releases S4 daily allowance when S2 hold fails for INSUFFICIENT_FUNDS', async () => {
    const h = makeHarness({ insufficientFunds: true });

    await expect(
      h.service.payBill({ quoteId: QUOTE_ID, billerFields: fields }, 'idem-pay-insuff', {
        actorId: CUSTOMER_ID,
        actorType: 'CUSTOMER',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(h.fraud.reserveAllowance).toHaveBeenCalledTimes(1);
    expect(h.fraud.releaseAllowance).toHaveBeenCalledTimes(1);
    expect([...h.payments.values()][0].state).toBe('REJECTED');
  });

  it('Hard Case 3 - releases hold, creates HOLD_RELEASE RefundRecord, and returns FAILED on biller refusal (T6)', async () => {
    const h = makeHarness({
      payOutcome: { outcome: 'REFUSAL', reason: 'AMOUNT_MISMATCH' },
    });

    const result = await h.service.payBill(
      { quoteId: QUOTE_ID, billerFields: fields },
      'idem-pay-refuse',
      { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
    );

    expect(result.state).toBe('FAILED');
    expect(result.rejectionReason).toBe('AMOUNT_MISMATCH');
    expect(h.ledger.releaseHold).toHaveBeenCalledTimes(1);
    expect(h.fraud.releaseAllowance).toHaveBeenCalledTimes(1);
    expect(h.refundRecords).toHaveLength(1);
    expect(h.refundRecords[0]).toMatchObject({
      refundType: 'HOLD_RELEASE',
      principalEgp: '350.00',
      feeEgp: '2.50',
      status: 'POSTED',
    });
  });

  it('Hard Case 2 - keeps hold and schedules 1-min requery on live biller timeout (T7 -> UNKNOWN)', async () => {
    const h = makeHarness({
      payOutcome: { outcome: 'TIMEOUT', reason: 'ElectroCo 12s timeout' },
    });

    const result = await h.service.payBill(
      { quoteId: QUOTE_ID, billerFields: fields },
      'idem-pay-timeout',
      { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
    );

    expect(result.state).toBe('UNKNOWN');
    expect(result.nextAction).toBeTruthy();
    expect(h.ledger.releaseHold).not.toHaveBeenCalled();
    expect(h.ledger.settleHold).not.toHaveBeenCalled();
    expect(h.retries).toHaveLength(1);
    expect(h.retries[0]).toMatchObject({
      retryKind: 'TIMEOUT_REQUERY',
      attemptNo: 1,
      maxAttempts: 3,
      status: 'PENDING',
    });
  });

  it('S3-PAY-03 - stays SENTTOBILLER when TopUpNet accepts async submission', async () => {
    const h = makeHarness({
      payOutcome: { outcome: 'ACCEPTED', externalReference: 'TUN-1' },
    });

    const result = await h.service.payBill(
      { quoteId: QUOTE_ID, billerFields: fields },
      'idem-pay-topupnet',
      { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
    );

    expect(result.state).toBe('SENTTOBILLER');
    expect(h.ledger.releaseHold).not.toHaveBeenCalled();
    expect(h.ledger.settleHold).not.toHaveBeenCalled();
  });

  it('S3-PAY-03 - moves NetCo batch payments to PENDINGBATCH (T8) and keeps funds held', async () => {
    const h = makeHarness({
      settlementCycle: 'BATCH',
      payOutcome: { outcome: 'ENQUEUED', externalReference: 'NETCO-1' },
    });

    const result = await h.service.payBill(
      { quoteId: QUOTE_ID, billerFields: fields },
      'idem-pay-netco',
      { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
    );

    expect(result.state).toBe('PENDINGBATCH');
    expect(h.ledger.releaseHold).not.toHaveBeenCalled();
    expect(h.ledger.settleHold).not.toHaveBeenCalled();
    expect(h.retries).toHaveLength(1);
    expect(h.retries[0]).toMatchObject({ retryKind: 'BATCH_RESULT', status: 'PENDING' });
  });
});
