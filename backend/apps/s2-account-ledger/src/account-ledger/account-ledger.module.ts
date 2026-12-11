import { Module } from '@nestjs/common';
import { AccountBlockService } from './account-block-service.service';
import { AccountsWalletController } from './accounts-wallet.controller';
import { AccountsWalletService } from './accounts-wallet.service';
import { BalanceProjectionRebuilder } from './balance-projection-rebuilder.service';
import { CustomerService } from './customer-service.service';
import { InternalAccountBlockController } from './internal-account-block.controller';
import { InternalRefundsController } from './internal-refunds.controller';
import {
  AccountBlockRepository,
  PrismaAccountBlockRepository,
} from './repositories/account-block.repository';
import { CustomerRepository, PrismaCustomerRepository } from './repositories/customer.repository';
import {
  PrismaRefundRequestRepository,
  RefundRequestRepository,
} from './repositories/refund-request.repository';
import {
  PrismaWalletBalanceProjectionRepository,
  WalletBalanceProjectionRepository,
} from './repositories/wallet-balance-projection.repository';
import { PrismaWalletRepository, WalletRepository } from './repositories/wallet.repository';
import { RefundEligibilityPolicy } from './refund-eligibility-policy.service';
import { RefundService } from './refund-service.service';
import { TopUpService } from './top-up-service.service';
import { UpgradeTierPolicy } from './upgrade-tier-policy.service';
import { WalletService } from './wallet-service.service';

@Module({
  controllers: [
    AccountsWalletController,
    InternalRefundsController,
    InternalAccountBlockController,
  ],
  providers: [
    { provide: CustomerRepository, useClass: PrismaCustomerRepository },
    PrismaCustomerRepository,
    { provide: WalletRepository, useClass: PrismaWalletRepository },
    PrismaWalletRepository,
    {
      provide: WalletBalanceProjectionRepository,
      useClass: PrismaWalletBalanceProjectionRepository,
    },
    PrismaWalletBalanceProjectionRepository,
    { provide: AccountBlockRepository, useClass: PrismaAccountBlockRepository },
    PrismaAccountBlockRepository,
    { provide: RefundRequestRepository, useClass: PrismaRefundRequestRepository },
    PrismaRefundRequestRepository,
    AccountsWalletService,
    CustomerService,
    WalletService,
    TopUpService,
    RefundService,
    AccountBlockService,
    BalanceProjectionRebuilder,
    RefundEligibilityPolicy,
    UpgradeTierPolicy,
  ],
  exports: [
    CustomerRepository,
    WalletRepository,
    WalletBalanceProjectionRepository,
    AccountBlockRepository,
    RefundRequestRepository,
  ],
})
export class AccountLedgerModule {}
