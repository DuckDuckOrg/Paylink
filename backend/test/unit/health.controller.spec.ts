import { jest } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController, HealthService } from '@paylink/platform';

describe('HealthController', () => {
  let controller: HealthController;
  let database: { ping: jest.Mock<() => Promise<void>> };
  let redis: { ping: jest.Mock<() => Promise<string>> };
  const config = {
    get: jest.fn(
      (key: string) => ({ serviceName: 's1-access-security', serviceVersion: '1.2.3' })[key],
    ),
  };

  beforeEach(() => {
    database = { ping: jest.fn<() => Promise<void>>().mockResolvedValue(undefined) };
    redis = { ping: jest.fn<() => Promise<string>>().mockResolvedValue('PONG') };
    controller = new HealthController(
      new HealthService(database as never, redis as never, config as never),
    );
  });

  it('reports liveness without touching dependencies', () => {
    expect(controller.live()).toEqual({
      status: 'ok',
      service: 's1-access-security',
      version: '1.2.3',
    });
    expect(database.ping).not.toHaveBeenCalled();
    expect(redis.ping).not.toHaveBeenCalled();
  });

  it('reports readiness when Postgres and Redis are reachable', async () => {
    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      service: 's1-access-security',
      database: 'ok',
      cache: 'ok',
    });
  });

  it('stays ready when the optional cache is disabled', async () => {
    redis.ping.mockResolvedValueOnce('disabled');

    await expect(controller.ready()).resolves.toMatchObject({
      status: 'ok',
      database: 'ok',
      cache: 'disabled',
    });
  });

  it('reports degraded 200 when Redis is unavailable', async () => {
    redis.ping.mockRejectedValueOnce(new Error('redis unavailable'));

    await expect(controller.ready()).resolves.toMatchObject({
      status: 'degraded',
      database: 'ok',
      cache: 'error',
    });
  });

  it('returns 503 when Postgres is unavailable', async () => {
    database.ping.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(controller.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
