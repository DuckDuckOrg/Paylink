import { Injectable } from '@nestjs/common';
import { RedisService } from '@paylink/platform';

const TTL_SECONDS = 24 * 60 * 60;

/**
 * Fast negative/positive check in front of the durable `processed_event` row.
 * Redis is never the truth: a miss still goes to the database.
 */
export abstract class EventDedupeCache {
  abstract seen(eventId: string): Promise<boolean>;
  abstract remember(eventId: string): Promise<void>;
}

@Injectable()
export class RedisEventDedupeCache extends EventDedupeCache {
  constructor(private readonly redis: RedisService) {
    super();
  }

  async seen(eventId: string): Promise<boolean> {
    return (await this.redis.get(this.key(eventId))) !== null;
  }

  async remember(eventId: string): Promise<void> {
    await this.redis.set(this.key(eventId), '1', TTL_SECONDS);
  }

  private key(eventId: string): string {
    return `s6:processed:${eventId}`;
  }
}
