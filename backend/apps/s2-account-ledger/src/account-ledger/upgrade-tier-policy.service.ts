import { Injectable } from '@nestjs/common';
import type { VerificationTier } from '@prisma/client';

/** Tier is monotonic: BASIC may upgrade to VERIFIED, never back. */
@Injectable()
export class UpgradeTierPolicy {
  canUpgrade(current: VerificationTier): boolean {
    return current === 'BASIC';
  }

  nextTier(current: VerificationTier): VerificationTier {
    return current === 'BASIC' ? 'VERIFIED' : 'VERIFIED';
  }
}
