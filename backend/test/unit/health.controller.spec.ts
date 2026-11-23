import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from '../../apps/core-service/src/health/health.controller';
import { HealthService } from '../../apps/core-service/src/health/health.service';
import { RedisService } from '../../apps/core-service/src/infrastructure/cache/redis.service';
import { PrismaService } from '../../apps/core-service/src/infrastructure/database/prisma.service';

describe('HealthController', () => {
  let controller: HealthController;
  let prisma: { $queryRaw: jest.Mock };
  let redis: { ping: jest.Mock };

  beforeEach(async () => {
    prisma = { $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]) };
    redis = { ping: jest.fn().mockResolvedValue('PONG') };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    controller = module.get(HealthController);
  });

  it('reports liveness without touching dependencies', () => {
    expect(controller.live()).toEqual({ status: 'ok' });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(redis.ping).not.toHaveBeenCalled();
  });

  it('reports readiness when Postgres and Redis are reachable', async () => {
    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      database: 'ok',
      cache: 'ok',
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(redis.ping).toHaveBeenCalledTimes(1);
  });

  it('returns 503 when a dependency is unavailable', async () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(controller.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
