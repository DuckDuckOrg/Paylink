import { Injectable } from '@nestjs/common';

/** Monotonic fee-rule versioning; the repository's unique key enforces it. */
@Injectable()
export class FeeRuleVersioningService {
  nextVersion(currentMax: number): number {
    return currentMax + 1;
  }

  isEffectiveAt(rule: { effectiveFrom: Date; effectiveTo: Date | null }, at: Date): boolean {
    return rule.effectiveFrom <= at && (rule.effectiveTo === null || at < rule.effectiveTo);
  }
}
