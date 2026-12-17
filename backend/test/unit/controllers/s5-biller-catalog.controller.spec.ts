import { jest } from '@jest/globals';
import { NotFoundException, NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s5-biller-integration/src/app.module';
import { PrismaService } from '../../../apps/s5-biller-integration/src/database/prisma.service';
import { BillerCatalogService } from '../../../apps/s5-biller-integration/src/biller-catalog/biller-catalog.service';
import { buildServiceHarness } from '../../harness';

const CREATE = {
  code: 'ABC',
  name: 'ABC Biller',
  protocol: 'REST_JSON',
  adapterKey: 'abc',
  timeoutMs: 5000,
  settlementCycle: 'REAL_TIME',
  services: [
    {
      code: 'SVC',
      name: 'Svc',
      enabled: true,
      fields: [{ fieldName: 'phone', dataType: 'STRING', required: true, displayOrder: 1 }],
    },
  ],
};

describe('F3 - BillerCatalogController', () => {
  let app: import('@nestjs/common').INestApplication;
  let service: Record<string, jest.Mock>;

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    const stub = (msg: string) =>
      jest.fn(async () => {
        throw new NotImplementedException(msg);
      });
    service = {
      listBillers: stub('billers.list'),
      getServiceFields: stub('billers.fields'),
      createBiller: stub('billers.create'),
      updateBiller: stub('billers.update'),
      disableBiller: stub('billers.disable'),
      webhookSecret: jest.fn(async () => ({ secret: 's' })),
    };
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

  it('S5-CATALOG-01 - GET /billers delegates query and returns list', async () => {
    service.listBillers.mockResolvedValueOnce({ items: [], nextCursor: null });
    const res = await request(app.getHttpServer())
      .get(
        '/api/v1/billers?includeDisabled=true&limit=10&cursor=11111111-1111-4111-8111-111111111111',
      )
      .set('x-actor-roles', 'ADMIN');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
    expect(service.listBillers).toHaveBeenCalledWith(
      expect.objectContaining({
        includeDisabled: true,
        limit: 10,
        cursor: '11111111-1111-4111-8111-111111111111',
      }),
    );
  });

  it('S5-CATALOG-01 - GET /billers defaults query', async () => {
    service.listBillers.mockResolvedValueOnce({ items: [], nextCursor: null });
    const res = await request(app.getHttpServer()).get('/api/v1/billers');
    expect(res.status).toBe(200);
    expect(service.listBillers).toHaveBeenCalled();
  });

  it('S5-CATALOG-01 - GET /billers rejects includeDisabled for non-admin', async () => {
    service.listBillers.mockClear();
    const res = await request(app.getHttpServer())
      .get('/api/v1/billers?includeDisabled=true')
      .set('x-actor-roles', 'CUSTOMER');
    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(service.listBillers).not.toHaveBeenCalled();
  });

  it('S5-CATALOG-01 - GET /billers rejects invalid cursor', async () => {
    service.listBillers.mockClear();
    const res = await request(app.getHttpServer()).get('/api/v1/billers?cursor=garbage');
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(service.listBillers).not.toHaveBeenCalled();
  });

  it('S5-CATALOG-02 - GET /billers/:billerId/services/:serviceId/fields delegates params', async () => {
    service.getServiceFields.mockResolvedValueOnce({ items: [] });
    const res = await request(app.getHttpServer()).get('/api/v1/billers/b1/services/s1/fields');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [] });
    expect(service.getServiceFields).toHaveBeenCalledWith('b1', 's1');
  });

  it('S5-CATALOG-02 - GET /billers/:billerId/services/:serviceId/fields maps not found to 404 problem+json', async () => {
    service.getServiceFields.mockRejectedValueOnce(
      new NotFoundException({ code: 'NOT_FOUND', message: 'Biller not found.' }),
    );
    const res = await request(app.getHttpServer()).get('/api/v1/billers/b1/services/s1/fields');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('POST /admin/billers returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/admin/billers').send(CREATE);
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'billers.create',
    });
  });
  it('POST /admin/billers rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/billers')
      .send({ code: 'ABC' });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('PATCH /admin/billers/:billerId returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer())
      .patch('/api/v1/admin/billers/b1')
      .send({ name: 'New' });
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'billers.update',
      instance: '/api/v1/admin/billers/b1',
    });
  });
  it('PATCH /admin/billers/:billerId delegates params and body', async () => {
    service.updateBiller.mockResolvedValueOnce({ id: 'b1' });
    const res = await request(app.getHttpServer())
      .patch('/api/v1/admin/billers/b1')
      .send({ name: 'New' });
    expect(res.status).toBe(200);
    expect(service.updateBiller).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ name: 'New' }),
    );
  });

  it('POST /admin/billers/:billerId/disable returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/admin/billers/b1/disable');
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'billers.disable',
      instance: '/api/v1/admin/billers/b1/disable',
    });
  });
  it('POST /admin/billers/:billerId/disable delegates billerId', async () => {
    service.disableBiller.mockResolvedValueOnce({ id: 'b1', disabled: true });
    const res = await request(app.getHttpServer()).post('/api/v1/admin/billers/b1/disable');
    expect(res.status).toBe(201);
    expect(service.disableBiller).toHaveBeenCalledWith('b1');
  });
});
