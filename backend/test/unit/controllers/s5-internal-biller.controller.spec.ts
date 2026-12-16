import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s5-biller-integration/src/app.module';
import { PrismaService } from '../../../apps/s5-biller-integration/src/database/prisma.service';
import { BillerCatalogService } from '../../../apps/s5-biller-integration/src/biller-catalog/biller-catalog.service';
import { buildServiceHarness } from '../../harness';

describe('F3 - InternalBillerController', () => {
  let app: import('@nestjs/common').INestApplication;
  let service: { webhookSecret: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    service = { webhookSecret: jest.fn(async () => ({ secret: 's3cret' })) };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: BillerCatalogService, value: service }],
    });
    app = built.app;
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /internal/billers/:code/webhook-secret returns secret', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/internal/billers/TOPUPNET/webhook-secret',
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ secret: 's3cret' });
    expect(service.webhookSecret).toHaveBeenCalledWith('TOPUPNET');
  });

  it('GET /internal/billers/:code/webhook-secret returns 404 when missing', async () => {
    service.webhookSecret.mockRejectedValueOnce(
      new NotFoundException('biller X has no webhook secret'),
    );
    const res = await request(app.getHttpServer()).get('/api/v1/internal/billers/X/webhook-secret');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });
});
