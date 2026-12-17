import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s3-payment-orchestration/src/app.module';
import { PrismaService } from '../../../apps/s3-payment-orchestration/src/database/prisma.service';
import { PaymentsService } from '../../../apps/s3-payment-orchestration/src/payments/payments.service';
import { StepUpVerificationPort } from '../../../apps/s3-payment-orchestration/src/step-up/step-up-verification.port';
import { buildServiceHarness } from '../../harness';

const QUOTE_ID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
const REFUND_ID = '7c1d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e22';
const ACTOR_HEADERS = {
  'x-actor-id': '00000000-0000-4000-8000-000000000001',
  'x-actor-type': 'CUSTOMER',
  'x-session-id': '00000000-0000-4000-8000-000000000002',
};
const STEP_UP_HEADERS = {
  'x-step-up-token': 'su_test',
  ...ACTOR_HEADERS,
};
const notImpl = (msg: string) => new NotImplementedException(msg);

describe('F3 - PaymentsController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: Record<string, jest.Mock>;

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = {
      inquireBill: jest.fn(async () => {
        throw notImpl('payments.inquire');
      }),
      payBill: jest.fn(async () => {
        throw notImpl('payments.pay');
      }),
      searchPayments: jest.fn(async () => {
        throw notImpl('payments.search');
      }),
      getPayment: jest.fn(async () => {
        throw notImpl('payments.get');
      }),
      getPaymentHistory: jest.fn(async () => {
        throw notImpl('payments.history');
      }),
      requestRefund: jest.fn(async () => {
        throw notImpl('refunds.request');
      }),
      resolveUnknownPayment: jest.fn(async () => {
        throw notImpl('payments.resolveUnknown');
      }),
      approveRefund: jest.fn(async () => {
        throw notImpl('refunds.approve');
      }),
      rejectRefund: jest.fn(async () => {
        throw notImpl('refunds.reject');
      }),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: PaymentsService, value: svc },
        {
          token: StepUpVerificationPort,
          value: { verify: jest.fn(async () => undefined) },
        },
      ],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    for (const mock of Object.values(svc)) mock.mockClear();
  });

  it('POST /billers/:billerId/services/:serviceId/inquiries returns the quote with 200', async () => {
    svc.inquireBill.mockResolvedValueOnce({ quoteId: QUOTE_ID });
    const res = await request(app.getHttpServer())
      .post('/api/v1/billers/b1/services/s1/inquiries')
      .set(ACTOR_HEADERS)
      .send({ fields: [{ fieldName: 'phone', value: '0100' }] });
    expect(res.status).toBe(200);
    expect(svc.inquireBill).toHaveBeenCalledWith(
      'b1',
      's1',
      expect.objectContaining({ fields: [{ fieldName: 'phone', value: '0100' }] }),
      expect.objectContaining({ actorId: ACTOR_HEADERS['x-actor-id'], actorType: 'CUSTOMER' }),
    );
  });
  it('POST /billers/:billerId/services/:serviceId/inquiries rejects empty billerFields', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/billers/b1/services/s1/inquiries')
      .set(ACTOR_HEADERS)
      .send({ fields: [] });
    expect(res.status).toBe(400);
  });

  it('POST /payments returns the payment and a Location header', async () => {
    svc.payBill.mockResolvedValueOnce({ paymentRef: 'PL-1', state: 'COMPLETED' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set({ ...ACTOR_HEADERS, 'idempotency-key': 'key-12345678' })
      .send({ quoteId: QUOTE_ID, billerFields: [{ fieldName: 'phone', value: '0100' }] });
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe('/api/v1/payments/PL-1');
    expect(svc.payBill).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: QUOTE_ID }),
      'key-12345678',
      expect.objectContaining({ actorId: ACTOR_HEADERS['x-actor-id'] }),
    );
  });
  it('POST /payments rejects invalid quoteId', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set({ ...ACTOR_HEADERS, 'idempotency-key': 'key-12345678' })
      .send({ quoteId: 'nope', billerFields: [{ fieldName: 'phone', value: '0100' }] });
    expect(res.status).toBe(400);
  });

  it('GET /payments returns 200 with items and nextCursor', async () => {
    svc.searchPayments.mockResolvedValueOnce({
      items: [{ paymentRef: 'PL-1' }],
      nextCursor: 'next',
    });
    const res = await request(app.getHttpServer()).get('/api/v1/payments').set(ACTOR_HEADERS);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [{ paymentRef: 'PL-1' }], nextCursor: 'next' });
  });
  it('GET /payments delegates query', async () => {
    svc.searchPayments.mockResolvedValueOnce({ items: [] });
    const res = await request(app.getHttpServer())
      .get('/api/v1/payments?state=COMPLETED')
      .set(ACTOR_HEADERS);
    expect(res.status).toBe(200);
    expect(svc.searchPayments).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'COMPLETED' }),
      expect.objectContaining({ actorId: ACTOR_HEADERS['x-actor-id'] }),
    );
  });

  it('GET /payments/:paymentRef returns 200 with the detail', async () => {
    svc.getPayment.mockResolvedValueOnce({
      paymentRef: 'p1',
      closed: false,
      refundRequest: null,
      history: [],
    });
    const res = await request(app.getHttpServer()).get('/api/v1/payments/p1').set(ACTOR_HEADERS);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      paymentRef: 'p1',
      closed: false,
      refundRequest: null,
      history: [],
    });
  });
  it('GET /payments/:paymentRef delegates paymentRef', async () => {
    svc.getPayment.mockResolvedValueOnce({ paymentRef: 'p1' });
    const res = await request(app.getHttpServer()).get('/api/v1/payments/p1').set(ACTOR_HEADERS);
    expect(res.status).toBe(200);
    expect(svc.getPayment).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ actorId: ACTOR_HEADERS['x-actor-id'] }),
    );
  });

  it('GET /payments/:paymentRef/history returns 200 with items', async () => {
    svc.getPaymentHistory.mockResolvedValueOnce({
      paymentRef: 'p1',
      items: [{ historyId: 'h1', fromState: null, toState: 'INITIATED' }],
    });
    const res = await request(app.getHttpServer())
      .get('/api/v1/payments/p1/history')
      .set(ACTOR_HEADERS);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      paymentRef: 'p1',
      items: [{ historyId: 'h1', fromState: null, toState: 'INITIATED' }],
    });
  });
  it('GET /payments/:paymentRef/history delegates paymentRef', async () => {
    svc.getPaymentHistory.mockResolvedValueOnce([]);
    const res = await request(app.getHttpServer())
      .get('/api/v1/payments/p1/history')
      .set(ACTOR_HEADERS);
    expect(res.status).toBe(200);
    expect(svc.getPaymentHistory).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ actorId: ACTOR_HEADERS['x-actor-id'] }),
    );
  });

  it('POST /payments/:paymentRef/refunds returns 201 and passes the idempotency key and actor', async () => {
    svc.requestRefund.mockResolvedValueOnce({
      refundRequestId: 'r1',
      paymentRef: 'p1',
      status: 'REQUESTED',
      priorState: 'COMPLETED',
      refundDeadline: '2026-12-30T12:00:00.000Z',
      requestedAt: '2026-12-01T12:00:00.000Z',
      decidedAt: null,
      reasonCode: null,
    });
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/p1/refunds')
      .set({ ...ACTOR_HEADERS, 'idempotency-key': 'refund-key-12345678' })
      .send({ reason: 'Duplicate' });
    expect(res.status).toBe(201);
    expect(svc.requestRefund).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ reason: 'Duplicate' }),
      'refund-key-12345678',
      expect.objectContaining({ actorId: ACTOR_HEADERS['x-actor-id'], actorType: 'CUSTOMER' }),
    );
  });
  it('POST /payments/:paymentRef/refunds returns 200 for the released-Failed no-op', async () => {
    svc.requestRefund.mockResolvedValueOnce({
      paymentRef: 'p1',
      status: 'REJECTED',
      reasonCode: 'HOLD_ALREADY_RELEASED',
      priorState: 'FAILED',
      refundDeadline: null,
    });
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/p1/refunds')
      .set({ ...ACTOR_HEADERS, 'idempotency-key': 'refund-key-12345678' })
      .send({ reason: 'Duplicate' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ reasonCode: 'HOLD_ALREADY_RELEASED' });
  });
  it('POST /payments/:paymentRef/refunds rejects a STAFF actor without calling the service', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/p1/refunds')
      .set({ ...ACTOR_HEADERS, 'x-actor-type': 'STAFF', 'idempotency-key': 'refund-key-12345678' })
      .send({ reason: 'Duplicate' });
    expect(res.status).toBe(403);
    expect(svc.requestRefund).not.toHaveBeenCalled();
  });
  it('POST /payments/:paymentRef/refunds rejects a short reason', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/p1/refunds')
      .set({ ...ACTOR_HEADERS, 'idempotency-key': 'refund-key-12345678' })
      .send({ reason: 'x' });
    expect(res.status).toBe(400);
  });

  it('POST /support/payments/:paymentRef/resolution returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/support/payments/p1/resolution')
      .send({ outcome: 'COMPLETED', evidence: 'provider confirmed success' });
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'payments.resolveUnknown',
      instance: '/api/v1/support/payments/p1/resolution',
    });
  });
  it('POST /support/payments/:paymentRef/resolution rejects invalid action', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/support/payments/p1/resolution')
      .send({ outcome: 'MAYBE', evidence: 'x' });
    expect(res.status).toBe(400);
  });

  it('POST /refunds/:refundRequestId/approve returns 200', async () => {
    svc.approveRefund.mockResolvedValueOnce({ refundRequestId: REFUND_ID, status: 'APPROVED' });
    const res = await request(app.getHttpServer())
      .post(`/api/v1/refunds/${REFUND_ID}/approve`)
      .set({
        ...STEP_UP_HEADERS,
        'x-actor-type': 'STAFF',
        'x-actor-roles': 'SUPPORT',
        'idempotency-key': 'approve-key-12345678',
      })
      .send({ reason: 'verified by admin' });
    expect(res.status).toBe(200);
    expect(svc.approveRefund).toHaveBeenCalledWith(
      REFUND_ID,
      expect.objectContaining({ reason: 'verified by admin' }),
      'approve-key-12345678',
      expect.objectContaining({ actorType: 'STAFF' }),
    );
  });
  it('POST /refunds/:refundRequestId/approve rejects a non-UUID id', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/refunds/r1/approve')
      .set({ ...STEP_UP_HEADERS, 'x-actor-type': 'STAFF', 'x-actor-roles': 'SUPPORT' })
      .send({ reason: 'verified by admin' });
    expect(res.status).toBe(400);
    expect(svc.approveRefund).not.toHaveBeenCalled();
  });

  it('POST /refunds/:refundRequestId/reject returns 200', async () => {
    svc.rejectRefund.mockResolvedValueOnce({ refundRequestId: REFUND_ID, status: 'REJECTED' });
    const res = await request(app.getHttpServer())
      .post(`/api/v1/refunds/${REFUND_ID}/reject`)
      .set({
        ...STEP_UP_HEADERS,
        'x-actor-type': 'STAFF',
        'x-actor-roles': 'SUPPORT',
        'idempotency-key': 'reject-key-12345678',
      })
      .send({ reason: 'insufficient evidence' });
    expect(res.status).toBe(200);
    expect(svc.rejectRefund).toHaveBeenCalledWith(
      REFUND_ID,
      expect.objectContaining({ reason: 'insufficient evidence' }),
      'reject-key-12345678',
      expect.objectContaining({ actorType: 'STAFF' }),
    );
  });
  it('POST /refunds/:refundRequestId/reject rejects a non-UUID id', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/refunds/r1/reject')
      .set({ ...STEP_UP_HEADERS, 'x-actor-type': 'STAFF', 'x-actor-roles': 'SUPPORT' })
      .send({ reason: 'insufficient evidence' });
    expect(res.status).toBe(400);
    expect(svc.rejectRefund).not.toHaveBeenCalled();
  });
});
