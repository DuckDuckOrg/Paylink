import { Injectable } from '@nestjs/common';
import { UpgradeTierService } from './upgrade-tier.service';

/** Customer-facing entry to the tier upgrade flow; the policy lives in S2. */
@Injectable()
export class CustomerService {
  constructor(private readonly upgrades: UpgradeTierService) {}

  upgradeTier(customerId: string, evidence: string, actorId: string): Promise<unknown> {
    return this.upgrades.upgrade(customerId, evidence, actorId);
  }
}
