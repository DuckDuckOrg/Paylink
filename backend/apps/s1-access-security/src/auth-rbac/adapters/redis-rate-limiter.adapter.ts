import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { RedisService } from '@paylink/platform';
import { RateLimiterPort } from '../ports/rate-limiter.port';

/**
 * Fixed-window counter in Redis. For auth-sensitive endpoints S1 fails closed on
 * limiter outage: a missing counter must not silently disable brute-force limits.
 */
@Injectable()
export class RedisRateLimiterAdapter extends RateLimiterPort {
  constructor(private readonly redis: RedisService) {
    super();
  }

  async allow(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const hits = await this.redis.increment(key, windowSeconds);
    if (hits === 0) {
      // 0 means Redis disabled or increment failed. Fail closed for auth.
      throw new ServiceUnavailableException({
        type: 'urn:paylink:problem:dependency-unavailable',
        title: 'Rate limiter unavailable',
        status: 503,
        code: 'DEPENDENCY_UNAVAILABLE',
        detail: 'Authentication rate limiter is temporarily unavailable.',
      });
    }
    return hits <= limit;
  }
}
