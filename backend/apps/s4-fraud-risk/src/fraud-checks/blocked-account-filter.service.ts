import { Injectable } from '@nestjs/common';
import { FilterResult, PaymentFraudContext } from './domain/fraud-check';
import { FraudFilter } from './fraud-filter.service';
import { AccountStatusPort } from './ports/account-status-port.port';

@Injectable()
export class BlockedAccountFilter extends FraudFilter {
  constructor(private readonly accounts: AccountStatusPort) {
    super();
  }

  order(): number {
    return 10;
  }

  async apply(context: PaymentFraudContext): Promise<FilterResult> {
    const blocked = await this.accounts.isBlocked(context.subjectType, context.subjectId);
    return blocked
      ? { allowed: false, code: 'ACCOUNT_BLOCKED', reason: 'Account is blocked.' }
      : { allowed: true };
  }
}
