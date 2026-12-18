import { Injectable } from '@nestjs/common';
import { BillerIntegrationPort } from '../../payments/ports/biller-integration-port.port';
import { PaymentQueryPort } from '../../payments/ports/payment-query-port.port';
import type { BillerPaymentResult } from '../../payments/ports/biller-integration-port.port';

/** Adapts S5's biller hub to the resolver's normalized status query. */
@Injectable()
export class BillerPaymentQueryAdapter extends PaymentQueryPort {
  constructor(private readonly biller: BillerIntegrationPort) {
    super();
  }

  queryStatus(paymentRef: string): Promise<BillerPaymentResult> {
    return this.biller.queryStatus(paymentRef);
  }
}
