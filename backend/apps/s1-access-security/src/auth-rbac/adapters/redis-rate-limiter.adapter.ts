import { Injectable } from '@nestjs/common';
import { RedisService } from '@paylink/platform';
import { RateLimiterPort } from '../ports/rate-limiter.port';

/**
 * Fixed-window counter in Redis. Redis is ephemeral, so an outage (count 0)
 * degrades open; the OTP challenge's own attempt cap in Postgres still holds.
 */
@Injectable()
export class RedisRateLimiterAdapter extends RateLimiterPort {
  constructor(private readonly redis: RedisService) {
    super();
  }

  async allow(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const hits = await this.redis.increment(key, windowSeconds);
    return hits === 0 || hits <= limit;
  }
}
