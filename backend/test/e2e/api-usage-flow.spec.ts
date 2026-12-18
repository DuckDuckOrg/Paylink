import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../apps/s3-payment-orchestration/src/app.module';
import { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { StepUpVerificationPort } from '../../apps/s3-payment-orchestration/src/step-up/step-up-verification.port';
import { buildServiceHarness } from '../harness';
import { buildS3, feeRule, uuid } from '../doubles/s3-fakes';

const BILLER = uuid(10);
const SERVICE = uuid(11);
const CUSTOMER = uuid(1);
const SESSION = uuid(2);
const IDEMPOTENCY_KEY = 'e2e-payment-key-1';

const customerHeaders = {
  'x-actor-id': CUSTOMER,
  'x-actor-type': 'CUSTOMER',
  'x-actor-roles': 'CUSTOMER',
  'x-session-id': SESSION,
};

/**
 * End-to-end over the real HTTP surface of S3: controllers, guards, DTO
 * validation and problem+json, with the real PaymentsService wired to
 * in-memory repositories and biller/ledger fakes. Follows the order in
 * docs/api/api-usage.md.
 */
describe('E2E - documented API order (S3)', () => {
  let app: INestApplication;
  let s3: ReturnType<typeof buildS3>;

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    s3 = buildS3();
    s3.feeRules.rows.push(
      feeRule({ billerId: BILLER, formulaType: 'FLAT', flatAmountEgp: '2.50' }),
    );
    s3.catalog.add({ serviceId: SERVICE, billerId: BILLER });

    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: PaymentsService, value: s3.service },
        { token: StepUpVerificationPort, value: { verify: jest.fn(async () => undefined) } },
      ],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  it('walks inquiry -> pay -> detail -> history -> refund request -> approve', async () => {
    const server = app.getHttpServer();
    const fields = [{ fieldName: 'meter', value: 'ELC-1' }];

    // 1. Inquiry creates a five-minute quote.
    const inquiry = await request(server)
      .post(`/api/v1/billers/${BILLER}/services/${SERVICE}/inquiries`)
      .set(customerHeaders)
      .send({ fields });
    expect(inquiry.status).toBe(200);
    const quoteId = inquiry.body.quoteId as string;
    expect(quoteId).toBeTruthy();
    expect(inquiry.body.totalEgp).toBe('102.50');

    // 2. Pay consumes the quote under an idempotency key.
    const pay = await request(server)
      .post('/api/v1/payments')
      .set({ ...customerHeaders, 'idempotency-key': IDEMPOTENCY_KEY })
      .send({ quoteId, billerFields: fields });
    expect(pay.status).toBe(201);
    const paymentRef = pay.body.paymentRef as string;
    expect(pay.body.state).toBe('COMPLETED');

    // 2b. Replaying the same key returns the first result and does not charge twice.
    const replay = await request(server)
      .post('/api/v1/payments')
      .set({ ...customerHeaders, 'idempotency-key': IDEMPOTENCY_KEY })
      .send({ quoteId, billerFields: fields });
    expect(replay.status).toBe(201);
    expect(replay.body.paymentRef).toBe(paymentRef);
    expect(s3.payments.rows.size).toBe(1);

    // 3. Detail is owner-scoped.
    const detail = await request(server).get(`/api/v1/payments/${paymentRef}`).set(customerHeaders);
    expect(detail.status).toBe(200);
    expect(detail.body.paymentRef).toBe(paymentRef);

    // 4. History is chronological.
    const history = await request(server)
      .get(`/api/v1/payments/${paymentRef}/history`)
      .set(customerHeaders);
    expect(history.status).toBe(200);
    expect(history.body.items.length).toBeGreaterThanOrEqual(4);

    // 5. Refund request moves COMPLETED -> REFUNDREQUESTED.
    const refund = await request(server)
      .post(`/api/v1/payments/${paymentRef}/refunds`)
      .set({ ...customerHeaders, 'idempotency-key': 'e2e-refund-key-1' })
      .send({ reason: 'Duplicate charge' });
    expect([200, 201]).toContain(refund.status);
    const refundRequestId = refund.body.refundRequestId as string;
    expect(refundRequestId).toBeTruthy();

    // 6. Support approves after step-up; payment ends REFUNDED.
    const approve = await request(server)
      .post(`/api/v1/refunds/${refundRequestId}/approve`)
      .set({
        'x-actor-id': uuid(99),
        'x-actor-type': 'STAFF',
        'x-actor-roles': 'SUPPORT',
        'x-session-id': uuid(2),
        'x-step-up-token': 'su_e2e',
        'idempotency-key': 'e2e-approve-key-1',
      })
      .send({ reason: 'Verified duplicate' });
    expect(approve.status).toBe(200);
    expect([...s3.payments.rows.values()][0]?.state).toBe('REFUNDED');
  });
});
