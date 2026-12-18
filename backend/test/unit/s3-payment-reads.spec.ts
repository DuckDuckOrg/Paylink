import { jest } from '@jest/globals';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { PaymentClosedPolicy } from '../../apps/s3-payment-orchestration/src/payments/payment-closed-policy.service';
import { FeeCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-calculator.service';
import { FlatFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/flat-fee-strategy.service';
import { PercentWithFloorStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/percent-with-floor-strategy.service';
import { TieredFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/tiered-fee-strategy.service';
import { ZeroFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/zero-fee-strategy.service';
import { PromotionPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/promotion-policy.service';
import { RoundingPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/rounding-policy.service';
import { QuoteFactory } from '../../apps/s3-payment-orchestration/src/fees-commissions/quote-factory.service';

const CUSTOMER_1 = '00000000-0000-4000-8000-000000000001';
const CUSTOMER_2 = '00000000-0000-4000-8000-000000000002';
const AGENT_1 = '00000000-0000-4000-8000-000000000003';
const SUPPORT_1 = '00000000-0000-4000-8000-000000000099';

const makePayment = (overrides: Record<string, unknown> = {}) => ({
  paymentRef: 'PL-2026-READ-1',
  customerId: CUSTOMER_1,
  agentId: null,
  walletId: 'w-1',
  quoteId: 'q-1',
  billerId: 'b-1',
  serviceId: 's-1',
  amountEgp: '100.00',
  feeEgp: '2.50',
  totalEgp: '102.50',
  currency: 'EGP',
  state: 'COMPLETED',
  stateVersion: 3,
  actorType: 'CUSTOMER',
  actorId: CUSTOMER_1,
  rejectionReason: null,
  createdAt: new Date('2026-12-10T10:00:00Z'),
  updatedAt: new Date('2026-12-10T10:01:00Z'),
  completedAt: new Date('2026-12-10T10:01:00Z'),
  refundDeadline: new Date('2027-01-09T10:01:00Z'),
  ...overrides,
});

describe('S3-PAY-02 / S3-PAY-04 / S3-PAY-05 - payment reads', () => {
  const makeService = (rows: Array<Record<string, unknown>>) => {
    const rounding = new RoundingPolicy();
    const quoteFactory = new QuoteFactory(
      new FeeCalculator(
        new FlatFeeStrategy(),
        new PercentWithFloorStrategy(rounding),
        new TieredFeeStrategy(),
        new ZeroFeeStrategy(),
        new PromotionPolicy(),
      ),
    );
    const paymentRepo = {
      findByRef: jest.fn(async (ref: string) => rows.find((r) => r.paymentRef === ref) ?? null),
      search: jest.fn(async (filter: Record<string, unknown>) =>
        rows.filter((r) => {
          if (filter.customerId && r.customerId !== filter.customerId) return false;
          if (filter.agentId && r.agentId !== filter.agentId) return false;
          if (filter.state && r.state !== filter.state) return false;
          return true;
        }),
      ),
    };
    const historyRepo = {
      findByPayment: jest.fn(async (ref: string) => [
        {
          historyId: 'h-1',
          paymentRef: ref,
          fromState: null,
          toState: 'INITIATED',
          transitionEvent: 'PAYMENT_ACCEPTED',
          expectedStateVersion: 0,
          actorType: 'CUSTOMER',
          actorId: CUSTOMER_1,
          reason: null,
          occurredAt: new Date('2026-12-10T10:00:00Z'),
        },
        {
          historyId: 'h-2',
          paymentRef: ref,
          fromState: 'INITIATED',
          toState: 'COMPLETED',
          transitionEvent: 'BILLER_SUCCESS',
          expectedStateVersion: 1,
          actorType: 'CUSTOMER',
          actorId: CUSTOMER_1,
          reason: null,
          occurredAt: new Date('2026-12-10T10:01:00Z'),
        },
      ]),
    };
    const refundRequests = {
      findLatestForPayment: jest.fn(async () => null),
    };

    const service = new PaymentsService(
      paymentRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      quoteFactory,
      undefined,
      {
        historyRepo,
        refundRequests,
        closedPolicy: new PaymentClosedPolicy(),
      } as never,
    );
    return { service, paymentRepo, historyRepo };
  };

  it('S3-PAY-02 - scopes customer and agent searches to their own payments and allows support all', async () => {
    const p1 = makePayment({ paymentRef: 'PL-1', customerId: CUSTOMER_1, agentId: null });
    const p2 = makePayment({ paymentRef: 'PL-2', customerId: CUSTOMER_2, agentId: AGENT_1 });
    const { service } = makeService([p1, p2]);

    const c1 = await service.searchPayments({}, { actorId: CUSTOMER_1, actorType: 'CUSTOMER' });
    expect(c1.items.map((i: { paymentRef: string }) => i.paymentRef)).toEqual(['PL-1']);

    await expect(
      service.searchPayments(
        { customerId: CUSTOMER_2 },
        { actorId: CUSTOMER_1, actorType: 'CUSTOMER' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const a1 = await service.searchPayments({}, { actorId: AGENT_1, actorType: 'AGENT' });
    expect(a1.items.map((i: { paymentRef: string }) => i.paymentRef)).toEqual(['PL-2']);

    const staff = await service.searchPayments({}, { actorId: SUPPORT_1, actorType: 'STAFF' });
    expect(staff.items).toHaveLength(2);
  });

  it('S3-PAY-04 - returns PaymentDetail with closed flag and enforces ownership', async () => {
    const p1 = makePayment({
      paymentRef: 'PL-1',
      customerId: CUSTOMER_1,
      refundDeadline: new Date('2025-01-01T00:00:00Z'),
    });
    const { service } = makeService([p1]);

    const detail = await service.getPayment('PL-1', {
      actorId: CUSTOMER_1,
      actorType: 'CUSTOMER',
    });
    expect(detail).toMatchObject({
      paymentRef: 'PL-1',
      closed: true,
      refundRequest: null,
    });
    expect(detail.history).toHaveLength(2);

    await expect(
      service.getPayment('PL-1', { actorId: CUSTOMER_2, actorType: 'CUSTOMER' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      service.getPayment('PL-MISSING', { actorId: SUPPORT_1, actorType: 'STAFF' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('S3-PAY-05 - returns chronological PaymentHistoryView and enforces ownership', async () => {
    const p1 = makePayment({ paymentRef: 'PL-1', customerId: CUSTOMER_1 });
    const { service } = makeService([p1]);

    const historyView = await service.getPaymentHistory('PL-1', {
      actorId: CUSTOMER_1,
      actorType: 'CUSTOMER',
    });
    expect(historyView.paymentRef).toBe('PL-1');
    expect(historyView.items).toHaveLength(2);

    await expect(
      service.getPaymentHistory('PL-1', { actorId: CUSTOMER_2, actorType: 'CUSTOMER' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
