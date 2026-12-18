import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s4-fraud-risk/src/app.module';
import { PrismaService } from '../../../apps/s4-fraud-risk/src/database/prisma.service';
import { VelocityFilter } from '../../../apps/s4-fraud-risk/src/fraud-checks/velocity-filter.service';
import { buildServiceHarness } from '../../harness';

describe('F3 - InternalFraudController', () => {
  let app: import('@nestjs/common').INestApplication;
  let velocity: { check: jest.Mock; order: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    velocity.check.mockResolvedValue({ allowed: true });
  });

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    velocity = { check: jest.fn(async () => ({ allowed: true })), order: jest.fn(() => 30) };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: VelocityFilter, value: velocity }],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /internal/fraud/velocity-checks returns allowed result', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/fraud/velocity-checks')
      .send({
        subjectType: 'CUSTOMER',
        subjectId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
        attemptId: 'pay-1',
      });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ allowed: true });
  });

  it('POST /internal/fraud/velocity-checks rejects invalid payload', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/fraud/velocity-checks')
      .send({ subjectType: 'NOPE', subjectId: 'not-uuid', attemptId: '' });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(velocity.check).not.toHaveBeenCalled();
  });
});
