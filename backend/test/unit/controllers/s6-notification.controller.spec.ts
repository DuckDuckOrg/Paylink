import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s6-notification/src/app.module';
import { PrismaService } from '../../../apps/s6-notification/src/database/prisma.service';
import { NotificationService } from '../../../apps/s6-notification/src/notifications/notification.service';
import { buildServiceHarness } from '../../harness';

describe('F3 - NotificationController', () => {
  let app: import('@nestjs/common').INestApplication;
  let service: { listNotifications: jest.Mock; getNotification: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    service = {
      listNotifications: jest.fn(async () => {
        throw new NotImplementedException('notifications.list');
      }),
      getNotification: jest.fn(async () => {
        throw new NotImplementedException('notifications.get');
      }),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: NotificationService, value: service }],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /notifications returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/notifications');
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'notifications.list',
      instance: '/api/v1/notifications',
    });
  });

  it('GET /notifications rejects invalid status filter', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/notifications?status=LOST');
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('GET /notifications/:notificationId returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/notifications/n-1');
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'notifications.get',
      instance: '/api/v1/notifications/n-1',
    });
  });

  it('GET /notifications/:notificationId delegates the route param', async () => {
    service.getNotification.mockResolvedValueOnce({ id: 'n-1' });
    const res = await request(app.getHttpServer()).get('/api/v1/notifications/n-1');
    expect(res.status).toBe(200);
    expect(service.getNotification).toHaveBeenCalledWith('n-1');
  });
});
