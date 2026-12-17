import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../../../apps/s6-notification/src/app.module';
import { PrismaService } from '../../../apps/s6-notification/src/database/prisma.service';
import { NotificationQueryService } from '../../../apps/s6-notification/src/notifications/notification-query-service.service';
import { buildServiceHarness } from '../../harness';

const ACTOR = randomUUID();
const REQUEST_ID = 'test-request';
const asCustomer = { 'x-actor-id': ACTOR, 'x-actor-type': 'CUSTOMER' };

describe('S6-NOTIFY-01/02 - NotificationController', () => {
  let app: import('@nestjs/common').INestApplication;
  let query: { list: jest.Mock; get: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    query = {
      list: jest.fn(async () => ({ items: [], nextCursor: null })),
      get: jest.fn(async () => ({ notificationId: randomUUID() })),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: NotificationQueryService, value: query }],
    });
    app = built.app;
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('S6-NOTIFY-01 - GET /notifications without actor headers is 401', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('x-request-id', REQUEST_ID);

    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
      instance: '/api/v1/notifications',
      requestId: REQUEST_ID,
    });
    expect(query.list).not.toHaveBeenCalled();
  });

  it('S6-NOTIFY-01 - GET /notifications delegates actor, status, limit and cursor', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/notifications?status=SENT&limit=10&cursor=abc')
      .set(asCustomer);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
    expect(query.list).toHaveBeenCalledWith(
      { actorId: ACTOR, actorType: 'CUSTOMER' },
      expect.objectContaining({ status: 'SENT', limit: 10, cursor: 'abc' }),
    );
  });

  it('S6-NOTIFY-01 - rejects an invalid status', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/notifications?status=LOST')
      .set(asCustomer);

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('S6-NOTIFY-01 - limit boundary cases', async () => {
    const cases: Array<{ query: string; status: number }> = [
      { query: '?limit=1', status: 200 },
      { query: '?limit=100', status: 200 },
      { query: '?limit=0', status: 400 },
      { query: '?limit=101', status: 400 },
      { query: '?limit=abc', status: 400 },
      { query: '?limit=', status: 400 },
      { query: '', status: 200 },
    ];

    for (const testCase of cases) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/notifications${testCase.query}`)
        .set(asCustomer);
      expect({ query: testCase.query, status: res.status }).toEqual({
        query: testCase.query,
        status: testCase.status,
      });
    }
    expect(query.list).toHaveBeenLastCalledWith(
      { actorId: ACTOR, actorType: 'CUSTOMER' },
      expect.objectContaining({ limit: 25 }),
    );
  });

  it('S6-NOTIFY-01 - rejects an oversized cursor', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/notifications?cursor=${'a'.repeat(513)}`)
      .set(asCustomer);

    expect(res.status).toBe(400);
  });

  it('S6-NOTIFY-02 - GET /notifications/:id without actor headers is 401', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/notifications/${randomUUID()}`)
      .set('x-request-id', REQUEST_ID);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
      requestId: REQUEST_ID,
    });
    expect(query.get).not.toHaveBeenCalled();
  });

  it('S6-NOTIFY-02 - delegates the UUID and actor', async () => {
    const notificationId = randomUUID();
    query.get.mockResolvedValueOnce({ notificationId });

    const res = await request(app.getHttpServer())
      .get(`/api/v1/notifications/${notificationId}`)
      .set(asCustomer);

    expect(res.status).toBe(200);
    expect(query.get).toHaveBeenCalledWith(notificationId, {
      actorId: ACTOR,
      actorType: 'CUSTOMER',
    });
  });

  it('S6-NOTIFY-02 - a missing task is 404 problem+json', async () => {
    query.get.mockRejectedValueOnce(new NotFoundException('Notification not found'));

    const res = await request(app.getHttpServer())
      .get(`/api/v1/notifications/${randomUUID()}`)
      .set(asCustomer);

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});
