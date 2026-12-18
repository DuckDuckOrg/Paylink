import { Injectable } from '@nestjs/common';
import { PaymentClosedPolicy } from './payment-closed-policy.service';
import { PaymentStateHistoryRepository } from './repositories/payment-state-history.repository';
import { RefundRequestRepository } from './repositories/refund-request.repository';

/** Read-side collaborators for payment search, detail, history and Unknown resolution. */
@Injectable()
export class PaymentReadDependencies {
  constructor(
    readonly historyRepo: PaymentStateHistoryRepository,
    readonly refundRequests: RefundRequestRepository,
    readonly closedPolicy: PaymentClosedPolicy,
  ) {}
}
