import { ForbiddenException, Injectable, NotImplementedException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type {
  BlockAccountRequestDto,
  RegisterCustomerRequestDto,
  TopUpRequestDto,
  UnblockAccountRequestDto,
  UpgradeTierRequestDto,
  WalletHistoryQueryDto,
} from './dto/accounts-wallet.dto';
import type { AuditSearchQueryDto } from '../audit-trail/dto/audit.dto';
import type { ActorContext } from './actor-context';
import { RegistrationService } from './registration.service';
import { TopUpService } from './top-up-service.service';
import { UpgradeTierService } from './upgrade-tier.service';
import { WalletService } from './wallet-service.service';

@Injectable()
export class AccountsWalletService {
  constructor(
    private readonly registration: RegistrationService,
    private readonly upgrade: UpgradeTierService,
    private readonly wallets: WalletService,
    private readonly topUps: TopUpService,
  ) {}

  registerCustomer(request: RegisterCustomerRequestDto): Promise<unknown> {
    return this.registration.register(request);
  }

  upgradeTier(
    customerId: string,
    request: UpgradeTierRequestDto,
    actorId: string | undefined,
  ): Promise<unknown> {
    // The S1 gateway is the only edge and sets x-actor-id from the verified
    // principal; a client-supplied value never reaches here.
    if (!actorId || !isUUID(actorId)) {
      throw new ForbiddenException('Authenticated actor context is missing');
    }
    return this.upgrade.upgrade(customerId, request.evidence, actorId);
  }

  getWalletBalance(walletId: string, actor: ActorContext): Promise<unknown> {
    return this.wallets.getBalance(walletId, actor);
  }

  getWalletHistory(
    walletId: string,
    query: WalletHistoryQueryDto,
    actor: ActorContext,
  ): Promise<unknown> {
    return this.wallets.getHistory(walletId, query, actor);
  }

  topUpWallet(
    walletId: string,
    request: TopUpRequestDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<unknown> {
    return this.topUps.topUp(walletId, request, idempotencyKey, actor);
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
