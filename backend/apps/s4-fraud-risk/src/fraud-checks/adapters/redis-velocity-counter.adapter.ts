import { Injectable } from '@nestjs/common';
import { RedisService } from '@paylink/platform';
import { VelocityCounter } from '../ports/velocity-counter.port';

/** Ephemeral counter in Redis; the durable block lives in `s4_fraud`. */
@Injectable()
export class RedisVelocityCounter extends VelocityCounter {
  constructor(private readonly redis: RedisService) {
    super();
  }

  async hit(subjectKey: string, attemptId: string, windowSeconds: number): Promise<number> {
    const first = await this.redis.setIfAbsent(`velocity:attempt:${attemptId}`, '1', windowSeconds);
    if (!first) {
      return 0;
    }
    return this.redis.increment(`velocity:count:${subjectKey}`, windowSeconds);
  }
}
