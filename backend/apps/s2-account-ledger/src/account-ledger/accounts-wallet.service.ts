import { Injectable, NotImplementedException } from '@nestjs/common';
import { CustomerRepository } from './repositories/customer.repository';
import type {
  BlockAccountRequestDto,
  RegisterCustomerRequestDto,
  TopUpRequestDto,
  UnblockAccountRequestDto,
  UpgradeTierRequestDto,
  WalletHistoryQueryDto,
} from './dto/accounts-wallet.dto';
import type { AuditSearchQueryDto } from '../audit-trail/dto/audit.dto';

@Injectable()
export class AccountsWalletService {
  constructor(protected readonly repository: CustomerRepository) {}

  async registerCustomer(_request: RegisterCustomerRequestDto): Promise<never> {
    throw new NotImplementedException('customers.register');
  }

  async upgradeTier(_customerId: string, _request: UpgradeTierRequestDto): Promise<never> {
    throw new NotImplementedException('customers.upgradeTier');
  }

  async getWalletBalance(_walletId: string): Promise<never> {
    throw new NotImplementedException('wallets.balance');
  }

  async getWalletHistory(_walletId: string, _query: WalletHistoryQueryDto): Promise<never> {
    throw new NotImplementedException('wallets.history');
  }

  async topUpWallet(_walletId: string, _request: TopUpRequestDto): Promise<never> {
    throw new NotImplementedException('wallets.topUp');
  }

  async blockAccount(_accountId: string, _request: BlockAccountRequestDto): Promise<never> {
    throw new NotImplementedException('accounts.block');
  }

  async unblockAccount(_accountId: string, _request: UnblockAccountRequestDto): Promise<never> {
    throw new NotImplementedException('accounts.unblock');
  }

  async searchAuditRecords(_query: AuditSearchQueryDto): Promise<never> {
    throw new NotImplementedException('audit.search');
  }

  async getAuditRecord(_auditId: string): Promise<never> {
    throw new NotImplementedException('audit.get');
  }
}
