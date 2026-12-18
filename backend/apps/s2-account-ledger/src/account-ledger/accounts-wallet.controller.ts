import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { actorFromHeaders } from './actor-context';
import { AccountsWalletService } from './accounts-wallet.service';
import {
  BlockAccountRequestDto,
  ListWalletsQueryDto,
  RegisterCustomerRequestDto,
  SearchCustomersQueryDto,
  TopUpRequestDto,
  UnblockAccountRequestDto,
  UpgradeTierRequestDto,
  WalletHistoryQueryDto,
} from './dto/accounts-wallet.dto';
import { RequireStepUp } from './step-up/require-step-up.decorator';

type HeaderMap = Record<string, string | string[] | undefined>;

@Controller()
export class AccountsWalletController {
  constructor(private readonly accounts: AccountsWalletService) {}

  @Post('customers')
  registerCustomer(@Body() body: RegisterCustomerRequestDto): Promise<unknown> {
    return this.accounts.registerCustomer(body);
  }

  @Get('customers')
  searchCustomers(
    @Query() query: SearchCustomersQueryDto,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.accounts.searchCustomers(query, actorFromHeaders(headers));
  }

  @Get('wallets')
  listWallets(
    @Query() query: ListWalletsQueryDto,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.accounts.listWallets(query, actorFromHeaders(headers));
  }

  @Post('customers/:customerId/verification')
  @HttpCode(200)
  @RequireStepUp('CUSTOMER_VERIFY')
  upgradeTier(
    @Param('customerId', new ParseUUIDPipe()) customerId: string,
    @Body() body: UpgradeTierRequestDto,
    @Headers('x-actor-id') actorId?: string,
  ): Promise<unknown> {
    return this.accounts.upgradeTier(customerId, body, actorId);
  }

  @Get('wallets/:walletId')
  getWalletBalance(
    @Param('walletId', new ParseUUIDPipe()) walletId: string,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.accounts.getWalletBalance(walletId, actorFromHeaders(headers));
  }

  @Get('wallets/:walletId/transactions')
  getWalletHistory(
    @Param('walletId', new ParseUUIDPipe()) walletId: string,
    @Query() query: WalletHistoryQueryDto,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.accounts.getWalletHistory(walletId, query, actorFromHeaders(headers));
  }

  @Post('wallets/:walletId/top-ups')
  topUpWallet(
    @Param('walletId', new ParseUUIDPipe()) walletId: string,
    @Body() body: TopUpRequestDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.accounts.topUpWallet(walletId, body, idempotencyKey, actorFromHeaders(headers));
  }

  @Post('accounts/:accountId/block')
  @RequireStepUp('ACCOUNT_BLOCK')
  blockAccount(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Body() body: BlockAccountRequestDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.accounts.blockAccount(accountId, body, idempotencyKey, actorFromHeaders(headers));
  }

  @Post('accounts/:accountId/unblock')
  @HttpCode(200)
  @RequireStepUp('ACCOUNT_UNBLOCK')
  unblockAccount(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Body() body: UnblockAccountRequestDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.accounts.unblockAccount(accountId, body, idempotencyKey, actorFromHeaders(headers));
  }
}
