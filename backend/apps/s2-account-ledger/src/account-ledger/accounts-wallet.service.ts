import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { withTransactionRetry } from '@paylink/platform';
import { Prisma } from '@prisma/client';
import type { IdempotencyRecord } from '@prisma/client';
import { isUUID } from 'class-validator';
import type {
  BlockAccountRequestDto,
  ListWalletsQueryDto,
  RegisterCustomerRequestDto,
  SearchCustomersQueryDto,
  TopUpRequestDto,
  UnblockAccountRequestDto,
  UpgradeTierRequestDto,
  WalletHistoryQueryDto,
} from './dto/accounts-wallet.dto';
import { ActorContext, isSupport } from './actor-context';
import { requireIdempotencyKey } from './idempotency-key';
import { AccountBlockService } from './account-block-service.service';
import { CustomerService } from './customer-service.service';
import { IdempotencyKey, IdempotencyRecordRepository } from './ports/idempotency-record.repository';
import { RegistrationUnitOfWork } from './ports/registration-unit-of-work.port';
import { RegistrationService } from './registration.service';
import { TopUpService } from './top-up-service.service';
import { UpgradeTierService } from './upgrade-tier.service';
import { WalletService } from './wallet-service.service';

const BLOCK_ENDPOINT = 'POST /accounts/{accountId}/block';
const UNBLOCK_ENDPOINT = 'POST /accounts/{accountId}/unblock';
const RETENTION_DAYS = 7 * 365;

function retentionUntil(now: Date): Date {
  const until = new Date(now);
  until.setUTCDate(until.getUTCDate() + RETENTION_DAYS);
  return until;
}

@Injectable()
export class AccountsWalletService {
  constructor(
    private readonly registration: RegistrationService,
    private readonly upgrade: UpgradeTierService,
    private readonly wallets: WalletService,
    private readonly topUps: TopUpService,
    private readonly blocks: AccountBlockService,
    private readonly customers: CustomerService,
    private readonly idempotency: IdempotencyRecordRepository,
    private readonly uow: RegistrationUnitOfWork,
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

  searchCustomers(query: SearchCustomersQueryDto, actor: ActorContext): Promise<unknown> {
    return this.customers.search(query, actor);
  }

  listWallets(query: ListWalletsQueryDto, actor: ActorContext): Promise<unknown> {
    return this.wallets.listWallets(query, actor);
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

  async blockAccount(
    accountId: string,
    request: BlockAccountRequestDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<unknown> {
    this.requireSupport(actor);
    const keyValue = requireIdempotencyKey(idempotencyKey);
    const now = new Date();
    const payloadHash = this.hash([
      accountId,
      request.subjectType,
      request.reasonCode,
      request.reasonText,
      request.blockedUntil ?? null,
    ]);
    const key: IdempotencyKey = {
      actorType: 'STAFF',
      actorId: actor.actorId,
      endpoint: BLOCK_ENDPOINT,
      key: keyValue,
    };

    return withTransactionRetry(() =>
      this.uow.run(async (tx) => {
        const claim = await this.claim(tx, key, payloadHash, now);
        const replayed = this.replayed(claim);
        if (replayed) return replayed;

        const view = await this.blocks.block(
          accountId,
          request,
          { staffId: actor.actorId, label: 'support' },
          tx,
        );
        await this.idempotency.complete(key, 201, view as unknown as Prisma.InputJsonValue, tx);
        return view;
      }),
    );
  }

  async unblockAccount(
    accountId: string,
    request: UnblockAccountRequestDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<unknown> {
    this.requireSupport(actor);
    const keyValue = requireIdempotencyKey(idempotencyKey);
    const now = new Date();
    const payloadHash = this.hash([accountId, request.reasonText]);
    const key: IdempotencyKey = {
      actorType: 'STAFF',
      actorId: actor.actorId,
      endpoint: UNBLOCK_ENDPOINT,
      key: keyValue,
    };

    return withTransactionRetry(() =>
      this.uow.run(async (tx) => {
        const claim = await this.claim(tx, key, payloadHash, now);
        const replayed = this.replayed(claim);
        if (replayed) return replayed;

        const view = await this.blocks.unblockAccount(
          accountId,
          request.reasonText,
          { staffId: actor.actorId, label: 'support' },
          tx,
        );
        await this.idempotency.complete(key, 200, view as unknown as Prisma.InputJsonValue, tx);
        return view;
      }),
    );
  }

  private requireSupport(actor: ActorContext): void {
    if (!isSupport(actor)) {
      throw new ForbiddenException('SUPPORT role is required');
    }
  }

  private hash(fields: unknown[]): string {
    return createHash('sha256').update(JSON.stringify(fields), 'utf8').digest('hex');
  }

  private async claim(
    tx: Prisma.TransactionClient,
    key: IdempotencyKey,
    payloadHash: string,
    now: Date,
  ): Promise<IdempotencyRecord> {
    const claim = await this.idempotency.claim(
      {
        ...key,
        idempotencyId: randomUUID(),
        payloadHash,
        startedAt: now,
        retentionUntil: retentionUntil(now),
      },
      tx,
    );
    if (!claim.payloadHashMatches) {
      throw new ConflictException('Idempotency-Key reused with a different payload');
    }
    return claim.record;
  }

  private replayed(record: IdempotencyRecord): unknown | null {
    if (record.status !== 'COMPLETED') return null;
    if (record.responseStatus && record.responseStatus < 300) {
      return record.responseSnapshot;
    }
    throw new HttpException(
      (record.responseSnapshot as { message?: string }) ?? { message: 'Request failed' },
      record.responseStatus ?? 409,
    );
  }
}
