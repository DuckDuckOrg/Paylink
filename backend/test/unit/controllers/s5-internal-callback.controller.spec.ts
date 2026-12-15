import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s5-biller-integration/src/app.module';
import { PrismaService } from '../../../apps/s5-biller-integration/src/database/prisma.service';
import { CallbackDeduplicator } from '../../../apps/s5-biller-integration/src/biller-integration/callback-deduplicator.service';
import { buildServiceHarness } from '../../harness';

const BODY = {
  eventId: 'evt-1',
  paymentRef: 'PL-1',
  status: 'SUCCESS',
  occurredAt: '2026-12-11T08:00:00.000Z',
  nonce: 'n-1',
  payloadHash: 'a'.repeat(64),
  billerReference: 'B-1',
  amountEgp: '100.00',
};

describe('F3 - InternalCallbackController', () => {
  let app: import('@nestjs/common').INestApplication;
  let callbacks: { intake: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    callbacks = { intake: jest.fn(async () => ({ duplicate: false })) };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: CallbackDeduplicator, value: callbacks }],
    });
    app = built.app;
  });
  afterAll(async () => {
    await app.close();
  });

  it('POST /internal/billers/:code/callbacks returns intake result', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/billers/TOPUPNET/callbacks')
      .send(BODY);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ duplicate: false });
    expect(callbacks.intake).toHaveBeenCalledWith(
      'TOPUPNET',
      expect.objectContaining({ eventId: 'evt-1' }),
    );
  });

  it('POST /internal/billers/:code/callbacks rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/billers/TOPUPNET/callbacks')
      .send({ eventId: 'evt-1' });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });
});
