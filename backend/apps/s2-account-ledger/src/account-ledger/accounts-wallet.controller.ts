import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { AccountsWalletService } from './accounts-wallet.service';
import {
  BlockAccountRequestDto,
  RegisterCustomerRequestDto,
  TopUpRequestDto,
  UnblockAccountRequestDto,
  UpgradeTierRequestDto,
  WalletHistoryQueryDto,
} from './dto/accounts-wallet.dto';

@Controller()
export class AccountsWalletController {
  constructor(private readonly accounts: AccountsWalletService) {}

  @Post('customers')
  registerCustomer(@Body() body: RegisterCustomerRequestDto): Promise<unknown> {
    return this.accounts.registerCustomer(body);
  }

  @Post('customers/:customerId/verification')
  upgradeTier(
    @Param('customerId') customerId: string,
    @Body() body: UpgradeTierRequestDto,
  ): Promise<unknown> {
    return this.accounts.upgradeTier(customerId, body);
  }

  @Get('wallets/:walletId')
  getWalletBalance(@Param('walletId') walletId: string): Promise<unknown> {
    return this.accounts.getWalletBalance(walletId);
  }

  @Get('wallets/:walletId/transactions')
  getWalletHistory(
    @Param('walletId') walletId: string,
    @Query() query: WalletHistoryQueryDto,
  ): Promise<unknown> {
    return this.accounts.getWalletHistory(walletId, query);
  }

  @Post('wallets/:walletId/top-ups')
  topUpWallet(
    @Param('walletId') walletId: string,
    @Body() body: TopUpRequestDto,
  ): Promise<unknown> {
    return this.accounts.topUpWallet(walletId, body);
  }

  @Post('accounts/:accountId/block')
  @HttpCode(200)
  blockAccount(
    @Param('accountId') accountId: string,
    @Body() body: BlockAccountRequestDto,
  ): Promise<unknown> {
    return this.accounts.blockAccount(accountId, body);
  }

  @Post('accounts/:accountId/unblock')
  @HttpCode(200)
  unblockAccount(
    @Param('accountId') accountId: string,
    @Body() body: UnblockAccountRequestDto,
  ): Promise<unknown> {
    return this.accounts.unblockAccount(accountId, body);
  }
}
