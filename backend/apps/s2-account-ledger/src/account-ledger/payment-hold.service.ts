import { Injectable, NotFoundException } from '@nestjs/common';
import { withTransactionRetry } from '@paylink/platform';
import {
  CustomerWalletContext,
  HoldLedgerRepository,
  HoldStatusView,
  PlaceHoldInput,
  PlaceHoldResult,
  ReleaseHoldInput,
  ReleaseHoldResult,
  SettleHoldInput,
  SettleHoldResult,
} from './ports/hold-ledger.repository';
import { RegistrationUnitOfWork } from './ports/registration-unit-of-work.port';

@Injectable()
export class PaymentHoldService {
  constructor(
    private readonly uow: RegistrationUnitOfWork,
    private readonly holds: HoldLedgerRepository,
  ) {}

  async getCustomerWalletContext(customerId: string): Promise<CustomerWalletContext> {
    const context = await this.holds.findCustomerWalletContext(customerId);
    if (!context) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Customer wallet not found.' });
    }
    return context;
  }

  async getHoldStatus(paymentRef: string): Promise<HoldStatusView> {
    const hold = await this.holds.getHoldStatus(paymentRef);
    if (!hold) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Fund hold not found.' });
    }
    return hold;
  }

  placeHold(input: PlaceHoldInput): Promise<PlaceHoldResult> {
    return withTransactionRetry(() => this.uow.run((tx) => this.holds.placeHold(input, tx)));
  }

  settleHold(input: SettleHoldInput): Promise<SettleHoldResult> {
    return withTransactionRetry(() => this.uow.run((tx) => this.holds.settleHold(input, tx)));
  }

  releaseHold(input: ReleaseHoldInput): Promise<ReleaseHoldResult> {
    return withTransactionRetry(() => this.uow.run((tx) => this.holds.releaseHold(input, tx)));
  }
}
