import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../apps/s3-payment-orchestration/src/app.module';
import { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { StepUpVerificationPort } from '../../apps/s3-payment-orchestration/src/step-up/step-up-verification.port';
import { buildServiceHarness } from '../harness';

const QUOTE_ID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
const ACTOR_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';

const headers = (actorType: string, actorId = ACTOR_ID) => ({
  'x-actor-id': actorId,
  'x-actor-type': actorType,
  'x-session-id': SESSION_ID,
  'x-actor-roles': actorType === 'AGENT' ? 'AGENT' : 'CUSTOMER',
});

describe('S3-PAY-03 - owning-service actor policy', () => {
  let app: INestApplication;
  let payments: { inquireBill: jest.Mock; payBill: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    payments = {
      inquireBill: jest.fn(async () => ({ quoteId: QUOTE_ID })),
      payBill: jest.fn(async () => ({ paymentRef: 'PL-1', state: 'COMPLETED' })),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: PaymentsService, value: payments },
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
    payments.inquireBill.mockClear();
    payments.payBill.mockClear();
  });

  it('S3-PAY-01 - rejects an inquiry without gateway actor context with 403', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/billers/b1/services/s1/inquiries`)
      .send({ fields: [{ fieldName: 'meter', value: 'ELC-1' }] });

    expect(response.status).toBe(403);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(payments.inquireBill).not.toHaveBeenCalled();
  });

  it('S3-PAY-01 - rejects STAFF on the inquiry route with 403', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/billers/b1/services/s1/inquiries`)
      .set(headers('STAFF'))
      .send({ fields: [{ fieldName: 'meter', value: 'ELC-1' }] });

    expect(response.status).toBe(403);
    expect(payments.inquireBill).not.toHaveBeenCalled();
  });

  it('S3-PAY-01 - allows CUSTOMER on the inquiry route and passes the actor unchanged', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/billers/b1/services/s1/inquiries`)
      .set(headers('CUSTOMER'))
      .send({ fields: [{ fieldName: 'meter', value: 'ELC-1' }] });

    expect(response.status).toBe(200);
    expect(payments.inquireBill).toHaveBeenCalledWith(
      'b1',
      's1',
      expect.objectContaining({ fields: [{ fieldName: 'meter', value: 'ELC-1' }] }),
      expect.objectContaining({ actorId: ACTOR_ID, actorType: 'CUSTOMER', sessionId: SESSION_ID }),
    );
  });

  it('S3-PAY-03 - rejects SUPPORT on POST /payments with 403', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set({ ...headers('STAFF'), 'idempotency-key': 'key-12345678' })
      .send({ quoteId: QUOTE_ID, billerFields: [{ fieldName: 'meter', value: 'ELC-1' }] });

    expect(response.status).toBe(403);
    expect(payments.payBill).not.toHaveBeenCalled();
  });

  it('S3-PAY-03 - allows AGENT on POST /payments and passes the actor unchanged', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set({ ...headers('AGENT'), 'idempotency-key': 'key-12345678' })
      .send({ quoteId: QUOTE_ID, billerFields: [{ fieldName: 'meter', value: 'ELC-1' }] });

    expect(response.status).toBe(201);
    expect(response.headers.location).toBe('/api/v1/payments/PL-1');
    expect(payments.payBill).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: QUOTE_ID }),
      'key-12345678',
      expect.objectContaining({ actorId: ACTOR_ID, actorType: 'AGENT' }),
    );
  });

  it('S3-PAY-03 - rejects a malformed actor id with 403', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set({ ...headers('AGENT', 'not-a-uuid'), 'idempotency-key': 'key-12345678' })
      .send({ quoteId: QUOTE_ID, billerFields: [{ fieldName: 'meter', value: 'ELC-1' }] });

    expect(response.status).toBe(403);
    expect(payments.payBill).not.toHaveBeenCalled();
  });
});
