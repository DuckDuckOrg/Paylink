import { Injectable } from '@nestjs/common';
import { FilterResult, PaymentFraudContext } from './domain/fraud-check';
import { FraudFilter } from './fraud-filter.service';
import { VelocityCounter } from './ports/velocity-counter.port';
import { VelocityBlockRepository } from './repositories/velocity-block.repository';

export interface VelocityContext {
  subjectType: string;
  subjectId: string;
  /** One per payment attempt; an idempotent retry reuses it and is not counted. */
  attemptId: string;
  at?: Date;
}

export interface VelocityDecision {
  allowed: boolean;
}

export const VELOCITY_WINDOW_SECONDS = 60;
export const VELOCITY_ATTEMPT_LIMIT = 6;
export const VELOCITY_BLOCK_MS = 10 * 60 * 1000;

/**
 * The 6th accepted attempt in a rolling 60 s blocks the subject for 10 min.
 * The block is durable in S4; the counter is only a Redis cache.
 */
@Injectable()
export class VelocityFilter extends FraudFilter {
  constructor(
    private readonly counter: VelocityCounter,
    private readonly blocks: VelocityBlockRepository,
  ) {
    super();
  }

  order(): number {
    return 30;
  }

  apply(context: PaymentFraudContext): Promise<FilterResult> {
    return this.check({
      subjectType: context.subjectType,
      subjectId: context.subjectId,
      attemptId: context.paymentRef,
      at: context.occurredAt,
    });
  }

  async check(context: VelocityContext): Promise<VelocityDecision> {
    const at = context.at ?? new Date();

    if (await this.blocks.findActive(context.subjectType, context.subjectId, at)) {
      return { allowed: false };
    }

    const count = await this.counter.hit(
      `${context.subjectType}:${context.subjectId}`,
      context.attemptId,
      VELOCITY_WINDOW_SECONDS,
    );
    if (count < VELOCITY_ATTEMPT_LIMIT) {
      return { allowed: true };
    }

    await this.blocks.createWithAudit({
      subjectType: context.subjectType,
      subjectId: context.subjectId,
      reason: 'VELOCITY',
      attemptCount: count,
      windowStart: new Date(at.getTime() - VELOCITY_WINDOW_SECONDS * 1000),
      windowEnd: new Date(at.getTime() + VELOCITY_BLOCK_MS),
    });
    return { allowed: false };
  }
}
