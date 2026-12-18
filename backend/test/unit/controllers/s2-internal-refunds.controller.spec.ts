import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s2-account-ledger/src/app.module';
import { PrismaService } from '../../../apps/s2-account-ledger/src/database/prisma.service';
import { RefundService } from '../../../apps/s2-account-ledger/src/account-ledger/refund-service.service';
import { buildServiceHarness } from '../../harness';

const SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000000';

describe('F3 - InternalRefundsController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: { credit: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = { credit: jest.fn(async () => ({ ledgerTransactionId: 'lt-1' })) };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: RefundService, value: svc }],
    });
    app = built.app;
  });
  afterAll(async () => {
    await app.close();
  });

  it('rejects a missing or mismatched idempotency key', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/refunds/r-1/credit')
      .send({ paymentRef: 'PL-1' });
    expect(res.status).toBe(400);
    expect(svc.credit).not.toHaveBeenCalled();
  });

  it('delegates the credit key, paymentRef and system actor', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/refunds/r-1/credit')
      .set('idempotency-key', 'r-1')
      .send({ paymentRef: 'PL-1' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ledgerTransactionId: 'lt-1' });
    expect(svc.credit).toHaveBeenCalledWith({
      idempotencyKey: 'r-1',
      paymentRef: 'PL-1',
      actorType: 'SYSTEM',
      actorId: SYSTEM_ACTOR_ID,
    });
  });
});
