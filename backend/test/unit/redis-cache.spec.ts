import type { ConfigService } from '@paylink/platform';
import { RedisService } from '@paylink/platform';
import type Redis from 'ioredis';
import { RedisEventDedupeCache } from '../../apps/s6-notification/src/notifications/ports/event-dedupe-cache.port';

const config = { get: () => undefined } as unknown as ConfigService;

/** Swap the real ioredis client for a fake while running the real RedisService methods. */
function withClient(client: Redis): RedisService {
  const service = new RedisService(config);
  (service as unknown as { client: Redis }).client = client;
  return service;
}

describe('S6-NOTIFY-02 - consumer dedupe cache', () => {
  it('degrades to a miss and a no-op write when Redis is disabled', async () => {
    const cache = new RedisEventDedupeCache(new RedisService(config));

    await expect(cache.seen('event-1')).resolves.toBe(false);
    await expect(cache.remember('event-1')).resolves.toBeUndefined();
  });

  it('writes the event id under the s6 prefix with a 24h TTL', async () => {
    const writes: Array<{ key: string; value: string; ttl: number }> = [];
    const reads: string[] = [];
    const client = {
      get: async (key: string) => {
        reads.push(key);
        return '1';
      },
      set: async (key: string, value: string, _mode: string, ttl: number) => {
        writes.push({ key, value, ttl });
      },
      del: async () => 0,
      status: 'ready',
      quit: async () => 'OK',
    } as unknown as Redis;
    const cache = new RedisEventDedupeCache(withClient(client));

    await expect(cache.seen('event-1')).resolves.toBe(true);
    await cache.remember('event-1');

    expect(reads).toEqual(['s6:processed:event-1']);
    expect(writes).toEqual([{ key: 's6:processed:event-1', value: '1', ttl: 24 * 60 * 60 }]);
  });

  it('reports disabled and no-ops every client call without Redis', async () => {
    const redis = new RedisService(config);

    expect(redis.enabled).toBe(false);
    await expect(redis.ping()).resolves.toBe('disabled');
    await expect(redis.get('k')).resolves.toBeNull();
    await expect(redis.set('k', 'v', 10)).resolves.toBeUndefined();
    await expect(redis.del('k')).resolves.toBeUndefined();
  });

  it('passes ping, get, set and del through to the client', async () => {
    const calls: string[] = [];
    const client = {
      ping: async () => {
        calls.push('ping');
        return 'PONG';
      },
      get: async (key: string) => {
        calls.push(`get ${key}`);
        return null;
      },
      set: async (key: string, value: string, mode: string, ttl: number) => {
        calls.push(`set ${key} ${value} ${mode} ${ttl}`);
        return 'OK';
      },
      del: async (key: string) => {
        calls.push(`del ${key}`);
        return 1;
      },
      status: 'ready',
      quit: async () => 'OK',
    } as unknown as Redis;
    const redis = withClient(client);

    expect(redis.enabled).toBe(true);
    await expect(redis.ping()).resolves.toBe('PONG');
    await expect(redis.get('k')).resolves.toBeNull();
    await redis.set('k', 'v', 10);
    await redis.del('k');

    expect(calls).toEqual(['ping', 'get k', 'set k v EX 10', 'del k']);
  });
});
