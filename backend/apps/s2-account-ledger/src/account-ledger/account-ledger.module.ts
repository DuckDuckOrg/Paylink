import { Module } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { AccountBlockService } from './account-block-service.service';
import { AccountsWalletController } from './accounts-wallet.controller';
import { AccountsWalletService } from './accounts-wallet.service';
import { BalanceProjectionRebuilder } from './balance-projection-rebuilder.service';
import { CustomerService } from './customer-service.service';
import { InternalAccountBlockController } from './internal-account-block.controller';
import { InternalLedgerController } from './internal-ledger.controller';
import { InternalRefundsController } from './internal-refunds.controller';
import { FakeCardGatewayAdapter } from './card-gateway.fake';
import { CardGatewayPort } from './ports/card-gateway.port';
import { HoldLedgerRepository } from './ports/hold-ledger.repository';
import { IdempotencyRecordRepository } from './ports/idempotency-record.repository';
import { IdentityProvisioningPort } from './ports/identity-provisioning.port';
import { LedgerRepository } from './ports/ledger.repository';
import { S2OutboxEventRepository } from './ports/outbox-event.repository';
import { RegistrationAttemptRepository } from './ports/registration-attempt.repository';
import { S2AuditRepository } from './ports/registration-audit.repository';
import { RegistrationDataRepository } from './ports/registration-data.port';
import { RegistrationUnitOfWork } from './ports/registration-unit-of-work.port';
import { WalletCreditRepository } from './ports/wallet-credit.repository';
import { StaffRoleRepository } from './ports/staff-role.repository';
import { TopUpRepository } from './ports/top-up.repository';
import { RegistrationKeyCryptoService } from './registration-key-crypto.service';
import { RegistrationKeyService } from './registration-key.service';
import { HttpIdentityProvisioningAdapter } from './http-identity-provisioning.adapter';
import { RegistrationService } from './registration.service';
import {
  AccountBlockRepository,
  PrismaAccountBlockRepository,
} from './repositories/account-block.repository';
import { CustomerRepository, PrismaCustomerRepository } from './repositories/customer.repository';
import { PrismaHoldLedgerRepository } from './repositories/prisma-hold-ledger.repository';
import { PrismaIdempotencyRecordRepository } from './repositories/prisma-idempotency-record.repository';
import { PrismaLedgerRepository } from './repositories/prisma-ledger.repository';
import { PrismaS2OutboxEventRepository } from './repositories/prisma-outbox-event.repository';
import { PrismaRegistrationAttemptRepository } from './repositories/prisma-registration-attempt.repository';
import { PrismaRegistrationAuditRepository } from './repositories/prisma-registration-audit.repository';
import { PrismaRegistrationDataRepository } from './repositories/prisma-registration-data.repository';
import { PrismaRegistrationUnitOfWork } from './repositories/prisma-registration-unit-of-work';
import { PrismaWalletCreditRepository } from './repositories/prisma-wallet-credit.repository';
import { PrismaStaffRoleRepository } from './repositories/prisma-staff-role.repository';
import { PrismaTopUpRepository } from './repositories/prisma-top-up.repository';
import {
  PrismaWalletBalanceProjectionRepository,
  WalletBalanceProjectionRepository,
} from './repositories/wallet-balance-projection.repository';
import { PrismaWalletRepository, WalletRepository } from './repositories/wallet.repository';
import { RefundEligibilityPolicy } from './refund-eligibility-policy.service';
import { RefundService } from './refund-service.service';
import { StepUpModule } from './step-up/step-up.module';
import { TopUpService } from './top-up-service.service';
import { PaymentHoldService } from './payment-hold.service';
import { UpgradeTierPolicy } from './upgrade-tier-policy.service';
import { UpgradeTierService } from './upgrade-tier.service';
import { WalletService } from './wallet-service.service';

function requiredSetting(config: ConfigService, key: string): string {
  const value = config.get<string>(key);
  if (!value) {
    throw new Error(`${key} is required for S2 registration`);
  }
  return value;
}

@Module({
  imports: [StepUpModule],
  controllers: [
    AccountsWalletController,
    InternalRefundsController,
    InternalAccountBlockController,
    InternalLedgerController,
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
    { provide: StaffRoleRepository, useClass: PrismaStaffRoleRepository },
    PrismaStaffRoleRepository,
    { provide: RegistrationAttemptRepository, useClass: PrismaRegistrationAttemptRepository },
    { provide: RegistrationDataRepository, useClass: PrismaRegistrationDataRepository },
    { provide: RegistrationUnitOfWork, useClass: PrismaRegistrationUnitOfWork },
    { provide: S2AuditRepository, useClass: PrismaRegistrationAuditRepository },
    { provide: S2OutboxEventRepository, useClass: PrismaS2OutboxEventRepository },
    { provide: IdentityProvisioningPort, useClass: HttpIdentityProvisioningAdapter },
    { provide: IdempotencyRecordRepository, useClass: PrismaIdempotencyRecordRepository },
    { provide: LedgerRepository, useClass: PrismaLedgerRepository },
    { provide: HoldLedgerRepository, useClass: PrismaHoldLedgerRepository },
    { provide: WalletCreditRepository, useClass: PrismaWalletCreditRepository },
    { provide: TopUpRepository, useClass: PrismaTopUpRepository },
    { provide: CardGatewayPort, useClass: FakeCardGatewayAdapter },
    {
      provide: RegistrationKeyService,
      useFactory: (config: ConfigService) =>
        new RegistrationKeyService(
          config.get<string>('S2_REGISTRATION_HMAC_KID') ?? 'k1',
          Buffer.from(requiredSetting(config, 'S2_REGISTRATION_HMAC_SECRET'), 'utf8'),
        ),
      inject: [ConfigService],
    },
    {
      provide: RegistrationKeyCryptoService,
      useFactory: (config: ConfigService) => {
        // Current key first; older keys stay until every attempt row expires.
        const secrets = (
          config.get<string>('S2_REGISTRATION_KEY_ENCRYPTION_SECRETS') ??
          requiredSetting(config, 'S2_REGISTRATION_KEY_ENCRYPTION_SECRET')
        )
          .split(',')
          .map((secret) => secret.trim())
          .filter(Boolean);
        return new RegistrationKeyCryptoService(
          secrets.map(RegistrationKeyCryptoService.keyFromSecret),
        );
      },
      inject: [ConfigService],
    },
    RegistrationService,
    UpgradeTierService,
    AccountsWalletService,
    CustomerService,
    WalletService,
    TopUpService,
    PaymentHoldService,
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
    StaffRoleRepository,
  ],
})
export class AccountLedgerModule {}
