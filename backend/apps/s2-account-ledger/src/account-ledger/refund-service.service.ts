import { Injectable } from '@nestjs/common';
import { withTransactionRetry } from '@paylink/platform';
import { RegistrationUnitOfWork } from './ports/registration-unit-of-work.port';
import {
  WalletCreditInput,
  WalletCreditRepository,
  WalletCreditResult,
} from './ports/wallet-credit.repository';

@Injectable()
export class RefundService {
  constructor(
    private readonly uow: RegistrationUnitOfWork,
    private readonly credits: WalletCreditRepository,
  ) {}

  credit(input: WalletCreditInput): Promise<WalletCreditResult> {
    return withTransactionRetry(() => this.uow.run((tx) => this.credits.credit(input, tx)));
  }
}
