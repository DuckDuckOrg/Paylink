import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s3-payment-orchestration/src/app.module';
import { PrismaService } from '../../../apps/s3-payment-orchestration/src/database/prisma.service';
import { PaymentsService } from '../../../apps/s3-payment-orchestration/src/payments/payments.service';
import { StepUpVerificationPort } from '../../../apps/s3-payment-orchestration/src/step-up/step-up-verification.port';
import { buildServiceHarness } from '../../harness';

const QUOTE_ID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
const STEP_UP_HEADERS = {
  'x-step-up-token': 'su_test',
  'x-actor-id': '00000000-0000-4000-8000-000000000001',
  'x-session-id': '00000000-0000-4000-8000-000000000002',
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

  it('POST /billers/:billerId/services/:serviceId/inquiries returns 200 and delegates actor', async () => {
    svc.inquireBill.mockResolvedValueOnce({ quoteId: 'q-1', totalEgp: '102.50' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/billers/b1/services/s1/inquiries')
      .set({ 'x-actor-id': STEP_UP_HEADERS['x-actor-id'], 'x-actor-type': 'CUSTOMER' })
      .send({ fields: [{ fieldName: 'phone', value: '0100' }] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ quoteId: 'q-1', totalEgp: '102.50' });
    expect(svc.inquireBill).toHaveBeenCalledWith(
      'b1',
      's1',
      expect.objectContaining({ fields: [{ fieldName: 'phone', value: '0100' }] }),
      { actorId: STEP_UP_HEADERS['x-actor-id'], actorType: 'CUSTOMER' },
    );
  });
  it('POST /billers/:billerId/services/:serviceId/inquiries rejects empty billerFields', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/billers/b1/services/s1/inquiries')
      .send({ fields: [] });
    expect(res.status).toBe(400);
  });

  it('POST /payments returns 201, Location header, and delegates idempotencyKey and actor', async () => {
    svc.payBill.mockResolvedValueOnce({ paymentRef: 'PL-2026-ABC', state: 'COMPLETED' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set({
        'idempotency-key': 'idem-pay-ctrl-1',
        'x-actor-id': STEP_UP_HEADERS['x-actor-id'],
        'x-actor-type': 'CUSTOMER',
      })
      .send({ quoteId: QUOTE_ID, billerFields: [{ fieldName: 'phone', value: '0100' }] });
    expect(res.status).toBe(201);
    expect(res.headers['location']).toBe('/api/v1/payments/PL-2026-ABC');
    expect(res.body).toEqual({ paymentRef: 'PL-2026-ABC', state: 'COMPLETED' });
    expect(svc.payBill).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: QUOTE_ID }),
      'idem-pay-ctrl-1',
      { actorId: STEP_UP_HEADERS['x-actor-id'], actorType: 'CUSTOMER' },
    );
  });
  it('POST /payments rejects invalid quoteId', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .send({ quoteId: 'nope', billerFields: [{ fieldName: 'phone', value: '0100' }] });
    expect(res.status).toBe(400);
  });

  it('GET /payments returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/payments');
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'payments.search',
      instance: '/api/v1/payments',
    });
  });
  it('GET /payments delegates query and actor', async () => {
    svc.searchPayments.mockResolvedValueOnce({ items: [] });
    const res = await request(app.getHttpServer())
      .get('/api/v1/payments?state=COMPLETED')
      .set({ 'x-actor-id': STEP_UP_HEADERS['x-actor-id'], 'x-actor-type': 'CUSTOMER' });
    expect(res.status).toBe(200);
    expect(svc.searchPayments).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'COMPLETED' }),
      {
        actorId: STEP_UP_HEADERS['x-actor-id'],
        actorType: 'CUSTOMER',
      },
    );
  });

  it('GET /payments/:paymentRef returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/payments/p1');
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'payments.get',
      instance: '/api/v1/payments/p1',
    });
  });
  it('GET /payments/:paymentRef delegates paymentRef and actor', async () => {
    svc.getPayment.mockResolvedValueOnce({ paymentRef: 'p1' });
    const res = await request(app.getHttpServer())
      .get('/api/v1/payments/p1')
      .set({ 'x-actor-id': STEP_UP_HEADERS['x-actor-id'], 'x-actor-type': 'CUSTOMER' });
    expect(res.status).toBe(200);
    expect(svc.getPayment).toHaveBeenCalledWith('p1', {
      actorId: STEP_UP_HEADERS['x-actor-id'],
      actorType: 'CUSTOMER',
    });
  });

  it('GET /payments/:paymentRef/history returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/payments/p1/history');
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'payments.history',
      instance: '/api/v1/payments/p1/history',
    });
  });
  it('GET /payments/:paymentRef/history delegates paymentRef and actor', async () => {
    svc.getPaymentHistory.mockResolvedValueOnce([]);
    const res = await request(app.getHttpServer())
      .get('/api/v1/payments/p1/history')
      .set({ 'x-actor-id': STEP_UP_HEADERS['x-actor-id'], 'x-actor-type': 'CUSTOMER' });
    expect(res.status).toBe(200);
    expect(svc.getPaymentHistory).toHaveBeenCalledWith('p1', {
      actorId: STEP_UP_HEADERS['x-actor-id'],
      actorType: 'CUSTOMER',
    });
  });

  it('POST /payments/:paymentRef/refunds returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/p1/refunds')
      .send({ reason: 'Duplicate' });
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'refunds.request',
      instance: '/api/v1/payments/p1/refunds',
    });
  });
  it('POST /payments/:paymentRef/refunds delegates params, body, key and actor', async () => {
    svc.requestRefund.mockResolvedValueOnce({ id: 'r1' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/p1/refunds')
      .set({
        'idempotency-key': 'idem-refund-1',
        'x-actor-id': STEP_UP_HEADERS['x-actor-id'],
        'x-actor-type': 'CUSTOMER',
      })
      .send({ reason: 'Duplicate' });
    expect(res.status).toBe(201);
    expect(svc.requestRefund).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ reason: 'Duplicate' }),
      'idem-refund-1',
      { actorId: STEP_UP_HEADERS['x-actor-id'], actorType: 'CUSTOMER' },
    );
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

  it('POST /refunds/:refundRequestId/approve returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/refunds/r1/approve')
      .set(STEP_UP_HEADERS)
      .send({ reason: 'verified by admin' });
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'refunds.approve',
      instance: '/api/v1/refunds/r1/approve',
    });
  });
  it('POST /refunds/:refundRequestId/approve delegates refundRequestId, key and actor', async () => {
    svc.approveRefund.mockResolvedValueOnce({ id: 'r1', status: 'APPROVED' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/refunds/r1/approve')
      .set({ ...STEP_UP_HEADERS, 'x-actor-type': 'STAFF', 'idempotency-key': 'idem-approve-1' })
      .send({ reason: 'verified by admin' });
    expect(res.status).toBe(200);
    expect(svc.approveRefund).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ reason: 'verified by admin' }),
      'idem-approve-1',
      { actorId: STEP_UP_HEADERS['x-actor-id'], actorType: 'STAFF' },
    );
  });

  it('POST /refunds/:refundRequestId/reject returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/refunds/r1/reject')
      .set(STEP_UP_HEADERS)
      .send({ reason: 'insufficient evidence' });
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'refunds.reject',
      instance: '/api/v1/refunds/r1/reject',
    });
  });
  it('POST /refunds/:refundRequestId/reject delegates refundRequestId, key and actor', async () => {
    svc.rejectRefund.mockResolvedValueOnce({ id: 'r1', status: 'REJECTED' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/refunds/r1/reject')
      .set({ ...STEP_UP_HEADERS, 'x-actor-type': 'STAFF', 'idempotency-key': 'idem-reject-1' })
      .send({ reason: 'insufficient evidence' });
    expect(res.status).toBe(200);
    expect(svc.rejectRefund).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ reason: 'insufficient evidence' }),
      'idem-reject-1',
      { actorId: STEP_UP_HEADERS['x-actor-id'], actorType: 'STAFF' },
    );
  });
});
