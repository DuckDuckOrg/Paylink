import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { ManualBlockPort } from './ports/manual-block.port';
import { VelocityBlockPort } from './ports/velocity-block.port';

export interface PaymentBlockContext {
  subjectType: 'CUSTOMER' | 'AGENT';
  subjectId: string;
  /** One per payment attempt; an idempotent retry reuses it. */
  attemptId: string;
}

/**
 * A payment is blocked by either owner: S2 for a manual block, S4 for a
 * velocity block. Both are checked before any money moves; the first block
 * wins and no further call is made.
 */
@Injectable()
export class PaymentBlockPolicy {
  constructor(
    private readonly manual: ManualBlockPort,
    private readonly velocity: VelocityBlockPort,
  ) {}

  async assertNotBlocked(context: PaymentBlockContext): Promise<void> {
    if (await this.manual.isBlocked(context.subjectType, context.subjectId)) {
      throw new UnprocessableEntityException({
        code: 'ACCOUNT_BLOCKED',
        message: 'account is blocked',
      });
    }

    if (await this.velocity.isBlocked(context.subjectType, context.subjectId, context.attemptId)) {
      throw new UnprocessableEntityException({
        code: 'ACCOUNT_BLOCKED',
        message: 'account is temporarily blocked for unusual activity',
      });
    }
  }
}
