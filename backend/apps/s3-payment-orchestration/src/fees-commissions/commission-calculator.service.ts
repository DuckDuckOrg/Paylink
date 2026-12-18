import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import { FeeMath } from './fee-math';

/**
 * Agent commission is 40% of the collected service fee, rounded half-up once.
 * A zero-fee promotion therefore yields zero commission. The reversal is the
 * same amount on a linked REVERSED row; it is never a second accrual.
 */
@Injectable()
export class CommissionCalculator {
  static readonly RATE_BPS = 4000;

  calculate(fee: Money, _agentId: string): Money {
    return FeeMath.multiplyBps(fee, CommissionCalculator.RATE_BPS);
  }

  reverse(fee: Money, agentId: string): Money {
    return this.calculate(fee, agentId);
  }
}
