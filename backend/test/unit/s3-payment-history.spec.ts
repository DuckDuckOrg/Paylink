import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PaymentClosedPolicy } from '../../apps/s3-payment-orchestration/src/payments/payment-closed-policy.service';
import { PaymentSearchService } from '../../apps/s3-payment-orchestration/src/payments/payment-search-service.service';
import {
  MemoryPaymentRepository,
  MemoryPaymentStateHistoryRepository,
  MemoryRefundRecordRepository,
  MemoryRefundRequestRepository,
  actor,
  buildS3,
  historyRow,
  paymentRow,
  uuid,
} from '../doubles/s3-fakes';

const customer = uuid(1);
const otherCustomer = uuid(2);
const agent = uuid(3);

function buildHistory() {
  const payments = new MemoryPaymentRepository();
  const history = new MemoryPaymentStateHistoryRepository();
  const service = new PaymentSearchService(
    payments,
    history,
    new MemoryRefundRequestRepository(),
    new MemoryRefundRecordRepository(),
    new PaymentClosedPolicy(),
  );
  return { payments, history, service };
}

describe('S3-PAY-05 - payment history', () => {
  it('S3-PAY-05 - an unknown paymentRef is 404', async () => {
    const { service } = buildHistory();

    await expect(
      service.getHistory('PL-MISSING', actor({ actorId: customer })),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("S3-PAY-05 - another actor's payment is 403", async () => {
    const { payments, service } = buildHistory();
    const payment = await payments.create(paymentRow({ customerId: otherCustomer }));

    await expect(
      service.getHistory(payment.paymentRef, actor({ actorId: customer })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S3-PAY-05 - the owner and SUPPORT read the full history', async () => {
    const { payments, history, service } = buildHistory();
    const payment = await payments.create(paymentRow({ customerId: customer, agentId: agent }));
    history.rows.push(
      historyRow({ paymentRef: payment.paymentRef }),
      historyRow({ paymentRef: payment.paymentRef, toState: 'FUNDSHELD' }),
    );

    await expect(
      service.getHistory(payment.paymentRef, actor({ actorId: customer })),
    ).resolves.toMatchObject({ paymentRef: payment.paymentRef });
    await expect(
      service
        .getHistory(payment.paymentRef, actor({ actorId: agent, actorType: 'AGENT' }))
        .then((view) => view.items),
    ).resolves.toHaveLength(2);
    await expect(
      service
        .getHistory(
          payment.paymentRef,
          actor({ actorId: uuid(9), actorType: 'STAFF', roles: ['SUPPORT'] }),
        )
        .then((view) => view.items),
    ).resolves.toHaveLength(2);
  });

  it('S3-PAY-05 - a STAFF actor without SUPPORT is 403', async () => {
    const { payments, service } = buildHistory();
    const payment = await payments.create(paymentRow({ customerId: otherCustomer }));

    await expect(
      service.getHistory(
        payment.paymentRef,
        actor({ actorId: uuid(9), actorType: 'STAFF', roles: ['ADMIN'] }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S3-PAY-05 - items are ordered by occurredAt then historyId', async () => {
    const { payments, history, service } = buildHistory();
    const payment = await payments.create(paymentRow({ customerId: customer }));
    history.rows.push(
      historyRow({
        historyId: uuid(50_003),
        paymentRef: payment.paymentRef,
        toState: 'SENTTOBILLER',
        occurredAt: new Date('2026-12-04T09:00:00Z'),
      }),
      historyRow({
        historyId: uuid(50_002),
        paymentRef: payment.paymentRef,
        toState: 'FUNDSHELD',
        occurredAt: new Date('2026-12-04T09:00:00Z'),
      }),
      historyRow({
        historyId: uuid(50_001),
        paymentRef: payment.paymentRef,
        toState: 'INITIATED',
        occurredAt: new Date('2026-12-04T08:00:00Z'),
      }),
    );

    const view = await service.getHistory(payment.paymentRef, actor({ actorId: customer }));

    expect(view.items.map((row) => row.historyId)).toEqual([
      uuid(50_001),
      uuid(50_002),
      uuid(50_003),
    ]);
  });

  it('S3-PAY-05 - the initial row keeps fromState null', async () => {
    const { payments, history, service } = buildHistory();
    const payment = await payments.create(paymentRow({ customerId: customer }));
    history.rows.push(
      historyRow({ paymentRef: payment.paymentRef, fromState: null, toState: 'INITIATED' }),
    );

    const view = await service.getHistory(payment.paymentRef, actor({ actorId: customer }));

    expect(view.items[0].fromState).toBeNull();
  });

  it('S3-PAY-05 - every row maps historyId, states, event, expected version, actor, reason and occurredAt', async () => {
    const { payments, history, service } = buildHistory();
    const payment = await payments.create(paymentRow({ customerId: customer }));
    history.rows.push(
      historyRow({
        paymentRef: payment.paymentRef,
        fromState: 'FUNDSHELD',
        toState: 'UNKNOWN',
        transitionEvent: 'TIMEOUT',
        expectedStateVersion: 2,
        actorType: 'STAFF',
        actorId: uuid(9),
        reason: 'no authoritative biller answer',
        occurredAt: new Date('2026-12-04T09:30:00Z'),
      }),
    );

    const view = await service.getHistory(payment.paymentRef, actor({ actorId: customer }));

    expect(view.items[0]).toEqual({
      historyId: history.rows[0].historyId,
      fromState: 'FUNDSHELD',
      toState: 'UNKNOWN',
      transitionEvent: 'TIMEOUT',
      expectedStateVersion: 2,
      actorType: 'STAFF',
      actorId: uuid(9),
      reason: 'no authoritative biller answer',
      occurredAt: '2026-12-04T09:30:00.000Z',
    });
  });

  it('S3-PAY-05 - PaymentsService delegates history to the read service', async () => {
    const built = buildS3();
    const payment = await built.payments.create(paymentRow({ customerId: customer }));

    const view = await built.service.getPaymentHistory(
      payment.paymentRef,
      actor({ actorId: customer }),
    );

    expect(view.paymentRef).toBe(payment.paymentRef);
  });
});
