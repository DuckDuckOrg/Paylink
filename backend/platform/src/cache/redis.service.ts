import { Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/**
 * Redis is optional: a service must boot without it. Readiness reports
 * `cache: "disabled"` and paths that need the cache fall back or fail closed.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis | null;

  constructor(config: ConfigService, @Optional() client?: Redis) {
    const url = config.get<string>('redisUrl');
    this.client =
      client ??
      (url
        ? new Redis(url, {
            lazyConnect: true,
            maxRetriesPerRequest: 1,
          })
        : null);
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  async ping(): Promise<'PONG' | 'disabled'> {
    if (!this.client) {
      return 'disabled';
    }

    return this.client.ping() as Promise<'PONG'>;
  }

  /** Cache-aside read. A disabled cache is always a miss; an outage is a miss. */
  async get(key: string): Promise<string | null> {
    if (!this.client) {
      return null;
    }

    try {
      return await this.client.get(key);
    } catch {
      return null;
    }
  }

  /** Ephemeral only: money, audit and idempotency never live here. Fails open. */
  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!this.client) {
      return;
    }

    try {
      await this.client.set(key, value, 'EX', ttlSeconds);
    } catch {
      // Cache outage must not fail the request; PostgreSQL holds the truth.
    }
  }

  /** Atomic counter with a TTL; an outage degrades to 0 so callers can decide. */
  async increment(key: string, ttlSeconds: number): Promise<number> {
    if (!this.client) {
      return 0;
    }

    try {
      const value = await this.client.incr(key);
      if (value === 1) {
        await this.client.expire(key, ttlSeconds);
      }
      return value;
    } catch {
      return 0;
    }
  }

  /** SET NX EX. True only for the first caller in the window; false on outage. */
  async setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (!this.client) {
      return false;
    }

    try {
      return (await this.client.set(key, value, 'EX', ttlSeconds, 'NX')) === 'OK';
    } catch {
      return false;
    }
  }

  async del(key: string): Promise<void> {
    if (!this.client) {
      return;
    }

    try {
      await this.client.del(key);
    } catch {
      // Best effort; a stale cache entry is reclaimed by TTL or the next write.
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client && this.client.status !== 'end') {
      await this.client.quit();
    }
  }
}
