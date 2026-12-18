import { Injectable } from '@nestjs/common';
import { RoundingPolicy } from './rounding-policy.service';

export const DEFAULT_AGENT_COMMISSION_RATE_BPS = 4000;

export interface CommissionCalculationResult {
  baseFeeEgp: string;
  rateBps: number;
  amountEgp: string;
}

@Injectable()
export class CommissionCalculator {
  constructor(private readonly rounding: RoundingPolicy) {}

  calculate(
    feeEgp: string,
    rateBps = DEFAULT_AGENT_COMMISSION_RATE_BPS,
  ): CommissionCalculationResult {
    return {
      baseFeeEgp: feeEgp,
      rateBps,
      amountEgp: this.rounding.multiplyBps(feeEgp, rateBps),
    };
  }
}
