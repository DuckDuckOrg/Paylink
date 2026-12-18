import { jest } from '@jest/globals';
import type { Payment, PaymentRetry } from '@prisma/client';
import { RetryPolicy } from '../../apps/s3-payment-orchestration/src/payments/retry-policy.service';
import { UnknownResolutionService } from '../../apps/s3-payment-orchestration/src/unknown-resolution/unknown-resolution-service.service';
import { UnknownResolverWorker } from '../../apps/s3-payment-orchestration/src/unknown-resolution/workers/unknown-resolver-worker.worker';

const payment = (overrides: Partial<Payment> = {}): Payment =>
  ({
    paymentRef: 'PL-2026-UNKNOWN-1',
    customerId: '00000000-0000-4000-8000-000000000001',
    agentId: null,
    walletId: 'w-1',
    quoteId: 'q-1',
    billerId: 'b-1',
    serviceId: 's-1',
    amountEgp: '350.00',
    feeEgp: '2.50',
    totalEgp: '352.50',
    currency: 'EGP',
    state: 'UNKNOWN',
    stateVersion: 3,
    actorType: 'CUSTOMER',
    actorId: '00000000-0000-4000-8000-000000000001',
    rejectionReason: 'timeout',
    createdAt: new Date('2026-12-18T10:00:00Z'),
    updatedAt: new Date('2026-12-18T10:00:10Z'),
    completedAt: null,
    refundDeadline: null,
    ...overrides,
  }) as Payment;

const retry = (overrides: Partial<PaymentRetry> = {}): PaymentRetry =>
  ({
    retryId: '00000000-0000-4000-8000-000000000010',
    paymentRef: 'PL-2026-UNKNOWN-1',
    retryKind: 'TIMEOUT_REQUERY',
    attemptNo: 1,
    maxAttempts: 3,
    nextDueAt: new Date('2026-12-18T10:01:00Z'),
    status: 'PENDING',
    lastResult: null,
    createdAt: new Date('2026-12-18T10:00:10Z'),
    ...overrides,
  }) as PaymentRetry;

describe('S3-UNKNOWN-01 - automatic re-query worker', () => {
  const build = (queryOutcome: string, attemptNo = 1) => {
    const row = retry({ attemptNo });
    const paymentRow = payment();
    const payments = {
      resolveUnknownPayment: jest.fn(async () => ({ state: 'COMPLETED' })),
    };
    const retries = {
      findDue: jest.fn(async () => [row]),
      save: jest.fn(async (saved: PaymentRetry) => Object.assign(row, saved)),
    };
    const paymentsRepo = { findByRef: jest.fn(async () => paymentRow) };
    const integration = { queryStatus: jest.fn(async () => ({ outcome: queryOutcome })) };
    const escalation = { escalate: jest.fn(async () => undefined) };
    const policy = new RetryPolicy();
    const resolution = new UnknownResolutionService(
      payments as never,
      retries as never,
      integration as never,
      policy,
      escalation as never,
    );
    const worker = new UnknownResolverWorker(retries as never, paymentsRepo as never, resolution, {
      get: () => undefined,
    } as never);
    return { worker, payments, retries, integration, escalation, row };
  };

  it('settles through the manual resolve path on SUCCESS and closes the retry', async () => {
    const h = build('SUCCESS');

    await expect(h.worker.runOnce(new Date('2026-12-18T10:02:00Z'))).resolves.toBe(1);
    expect(h.payments.resolveUnknownPayment).toHaveBeenCalledWith(
      'PL-2026-UNKNOWN-1',
      expect.objectContaining({ outcome: 'COMPLETED' }),
      expect.objectContaining({ actorType: 'STAFF', roles: ['SUPPORT'] }),
    );
    expect(h.row.status).toBe('DONE');
  });

  it('releases through the manual resolve path on REFUSAL', async () => {
    const h = build('REFUSAL');

    await h.worker.runOnce(new Date('2026-12-18T10:02:00Z'));
    expect(h.payments.resolveUnknownPayment).toHaveBeenCalledWith(
      'PL-2026-UNKNOWN-1',
      expect.objectContaining({ outcome: 'FAILED' }),
      expect.anything(),
    );
    expect(h.row.status).toBe('DONE');
  });

  it('advances the bounded schedule while the biller is pending', async () => {
    const h = build('PENDING', 1);
    const now = new Date('2026-12-18T10:02:00Z');

    await h.worker.runOnce(now);
    expect(h.payments.resolveUnknownPayment).not.toHaveBeenCalled();
    expect(h.row).toMatchObject({ status: 'PENDING', attemptNo: 2, lastResult: 'PENDING' });
    expect(h.row.nextDueAt.getTime()).toBe(now.getTime() + 5 * 60_000);
  });

  it('escalates after the last attempt instead of guessing the money outcome', async () => {
    const h = build('TIMEOUT', 3);

    await h.worker.runOnce(new Date('2026-12-18T10:20:00Z'));
    expect(h.escalation.escalate).toHaveBeenCalledWith(
      'PL-2026-UNKNOWN-1',
      expect.stringContaining('exhausted'),
    );
    expect(h.row.status).toBe('EXHAUSTED');
    expect(h.payments.resolveUnknownPayment).not.toHaveBeenCalled();
  });
});
