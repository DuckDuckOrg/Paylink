import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeFormulaType } from '@prisma/client';
import { FlatFeeStrategy, type FeeRuleInputs } from './flat-fee-strategy.service';
import { PercentWithFloorStrategy } from './percent-with-floor-strategy.service';
import { PromotionPolicy, type PromotionInput } from './promotion-policy.service';
import { TieredFeeStrategy } from './tiered-fee-strategy.service';
import { ZeroFeeStrategy } from './zero-fee-strategy.service';

export interface FeeRuleForCalculation extends FeeRuleInputs {
  feeRuleId: string;
  version: number;
  formulaType: FeeFormulaType;
}

export interface CalculateFeeInput {
  amountEgp: string;
  rule: FeeRuleForCalculation;
  promotion?: PromotionInput | null;
  now?: Date;
}

export interface FeeCalculationResult {
  amountEgp: string;
  feeEgp: string;
  totalEgp: string;
  feeRuleId: string;
  feeRuleVersion: number;
  promotionId: string | null;
}

@Injectable()
export class FeeCalculator {
  constructor(
    private readonly flat: FlatFeeStrategy,
    private readonly percentWithFloor: PercentWithFloorStrategy,
    private readonly tiered: TieredFeeStrategy,
    private readonly zero: ZeroFeeStrategy,
    private readonly promotionPolicy: PromotionPolicy,
  ) {}

  calculate(input: CalculateFeeInput): FeeCalculationResult {
    const amount = Money.from(input.amountEgp);
    const now = input.now ?? new Date();
    const activePromotion = this.promotionPolicy.resolve(input.promotion, now);

    let feeAmount: string;
    let promotionId: string | null = null;
    if (activePromotion) {
      feeAmount = activePromotion.feeOverrideEgp;
      promotionId = activePromotion.promotionId;
    } else {
      feeAmount = this.computeByFormula(amount.amount, input.rule);
    }

    const fee = Money.from(feeAmount);
    const total = amount.add(fee);

    return {
      amountEgp: amount.amount,
      feeEgp: fee.amount,
      totalEgp: total.amount,
      feeRuleId: input.rule.feeRuleId,
      feeRuleVersion: input.rule.version,
      promotionId,
    };
  }

  private computeByFormula(amountEgp: string, rule: FeeRuleForCalculation): string {
    switch (rule.formulaType) {
      case 'FLAT':
        return this.flat.calculate(amountEgp, rule);
      case 'PERCENT_WITH_FLOOR':
        return this.percentWithFloor.calculate(amountEgp, rule);
      case 'TIERED':
        return this.tiered.calculate(amountEgp, rule);
      case 'ZERO':
        return this.zero.calculate();
      default:
        throw new UnprocessableEntityException({
          code: 'UNPROCESSABLE_ENTITY',
          message: `Unsupported fee formula type: ${String(rule.formulaType)}`,
        });
    }
  }
}
