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

  it('POST /billers/:billerId/services/:serviceId/inquiries returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/billers/b1/services/s1/inquiries')
      .send({ fields: [{ fieldName: 'phone', value: '0100' }] });
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'payments.inquire',
      instance: '/api/v1/billers/b1/services/s1/inquiries',
    });
  });
  it('POST /billers/:billerId/services/:serviceId/inquiries rejects empty billerFields', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/billers/b1/services/s1/inquiries')
      .send({ fields: [] });
    expect(res.status).toBe(400);
  });

  it('POST /payments returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .send({ quoteId: QUOTE_ID, billerFields: [{ fieldName: 'phone', value: '0100' }] });
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'payments.pay',
      instance: '/api/v1/payments',
    });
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
  it('GET /payments delegates query', async () => {
    svc.searchPayments.mockResolvedValueOnce({ items: [] });
    const res = await request(app.getHttpServer()).get('/api/v1/payments?state=COMPLETED');
    expect(res.status).toBe(200);
    expect(svc.searchPayments).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'COMPLETED' }),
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
  it('GET /payments/:paymentRef delegates paymentRef', async () => {
    svc.getPayment.mockResolvedValueOnce({ paymentRef: 'p1' });
    const res = await request(app.getHttpServer()).get('/api/v1/payments/p1');
    expect(res.status).toBe(200);
    expect(svc.getPayment).toHaveBeenCalledWith('p1');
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
  it('GET /payments/:paymentRef/history delegates paymentRef', async () => {
    svc.getPaymentHistory.mockResolvedValueOnce([]);
    const res = await request(app.getHttpServer()).get('/api/v1/payments/p1/history');
    expect(res.status).toBe(200);
    expect(svc.getPaymentHistory).toHaveBeenCalledWith('p1');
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
  it('POST /payments/:paymentRef/refunds delegates params and body', async () => {
    svc.requestRefund.mockResolvedValueOnce({ id: 'r1' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments/p1/refunds')
      .send({ reason: 'Duplicate' });
    expect(res.status).toBe(201);
    expect(svc.requestRefund).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ reason: 'Duplicate' }),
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
  it('POST /refunds/:refundRequestId/approve delegates refundRequestId', async () => {
    svc.approveRefund.mockResolvedValueOnce({ id: 'r1', status: 'APPROVED' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/refunds/r1/approve')
      .set(STEP_UP_HEADERS)
      .send({ reason: 'verified by admin' });
    expect(res.status).toBe(200);
    expect(svc.approveRefund).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ reason: 'verified by admin' }),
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
  it('POST /refunds/:refundRequestId/reject delegates refundRequestId', async () => {
    svc.rejectRefund.mockResolvedValueOnce({ id: 'r1', status: 'REJECTED' });
    const res = await request(app.getHttpServer())
      .post('/api/v1/refunds/r1/reject')
      .set(STEP_UP_HEADERS)
      .send({ reason: 'insufficient evidence' });
    expect(res.status).toBe(200);
    expect(svc.rejectRefund).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ reason: 'insufficient evidence' }),
    );
  });
});
