import { createHash, randomUUID } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { withTransactionRetry } from '@paylink/platform';
import { Prisma } from '@prisma/client';
import type { IdempotencyRecord, TopUp, WalletBalanceProjection } from '@prisma/client';
import { RegistrationUnitOfWork } from './ports/registration-unit-of-work.port';
import { S2AuditRepository } from './ports/registration-audit.repository';
import { S2OutboxEventRepository } from './ports/outbox-event.repository';
import { ActorContext } from './actor-context';
import { TopUpRequestDto } from './dto/accounts-wallet.dto';
import {
  CardGatewayOutcome,
  CardGatewayPayloadMismatchError,
  CardGatewayPort,
} from './ports/card-gateway.port';
import {
  IdempotencyClaim,
  IdempotencyKey,
  IdempotencyRecordRepository,
} from './ports/idempotency-record.repository';
import { LedgerRepository } from './ports/ledger.repository';
import { TopUpRepository } from './ports/top-up.repository';
import { requireIdempotencyKey } from './idempotency-key';

const ENDPOINT = 'POST /wallets/{walletId}/top-ups';
const RETENTION_DAYS = 7 * 365;

export interface TopUpView {
  topUpId: string;
  amountEgp: string;
  source: 'CARD' | 'AGENT_CASH';
  ledgerTransactionId: string;
  createdAt: string;
}

type CardFinalize = { kind: 'credited'; view: TopUpView } | { kind: 'frozen' };

function retentionUntil(now: Date): Date {
  const until = new Date(now);
  until.setUTCDate(until.getUTCDate() + RETENTION_DAYS);
  return until;
}

@Injectable()
export class TopUpService {
  constructor(
    private readonly uow: RegistrationUnitOfWork,
    private readonly idempotency: IdempotencyRecordRepository,
    private readonly ledger: LedgerRepository,
    private readonly topUps: TopUpRepository,
    private readonly cards: CardGatewayPort,
    private readonly audit: S2AuditRepository,
    private readonly outbox: S2OutboxEventRepository,
  ) {}

  async topUp(
    walletId: string,
    request: TopUpRequestDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<TopUpView> {
    const keyValue = requireIdempotencyKey(idempotencyKey);
    if (actor.actorType !== 'CUSTOMER' && actor.actorType !== 'AGENT') {
      throw new ForbiddenException('Only customers and agents can top up');
    }

    if (!/^\d{1,12}\.\d{2}$/.test(request.amountEgp)) {
      throw new BadRequestException('amountEgp must be a two-place EGP decimal string');
    }
    const amount = new Prisma.Decimal(request.amountEgp);
    if (!amount.gt(0)) {
      throw new BadRequestException('amountEgp must be positive');
    }
    const amountEgp = amount.toFixed(2);

    const key = this.keyOf(actor, keyValue);
    const payloadHash = this.payloadHash(walletId, request, amountEgp);

    return request.source === 'CARD'
      ? this.cardTopUp(walletId, request, actor, key, payloadHash, amountEgp)
      : this.agentCashTopUp(walletId, request, actor, key, payloadHash, amountEgp);
  }

  private keyOf(actor: ActorContext, key: string): IdempotencyKey {
    return {
      actorType: actor.actorType as 'CUSTOMER' | 'AGENT',
      actorId: actor.actorId,
      endpoint: ENDPOINT,
      key,
    };
  }

  private payloadHash(walletId: string, request: TopUpRequestDto, amountEgp: string): string {
    // Canonical fields in a fixed order. The payload itself is never stored.
    return createHash('sha256')
      .update(
        JSON.stringify([
          walletId,
          request.source,
          amountEgp,
          request.card?.token ?? null,
          request.card?.last4 ?? null,
          request.customerId ?? null,
        ]),
        'utf8',
      )
      .digest('hex');
  }

  private chargeKey(key: IdempotencyKey): string {
    return createHash('sha256')
      .update(`${key.actorType}|${key.actorId}|${key.endpoint}|${key.key}`, 'utf8')
      .digest('hex');
  }

  private replayed(record: IdempotencyRecord): TopUpView | null {
    if (record.status !== 'COMPLETED') return null;
    if (record.responseStatus === 201) {
      return record.responseSnapshot as unknown as TopUpView;
    }
    throw new HttpException(
      (record.responseSnapshot as { message?: string }) ?? {
        message: 'Top-up failed',
      },
      record.responseStatus ?? 409,
    );
  }

  private async claim(
    tx: Prisma.TransactionClient,
    key: IdempotencyKey,
    payloadHash: string,
    now: Date,
  ): Promise<IdempotencyClaim> {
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
    return claim;
  }

  // ----------------------------------------------------------------- CARD

  private async cardTopUp(
    walletId: string,
    request: TopUpRequestDto,
    actor: ActorContext,
    key: IdempotencyKey,
    payloadHash: string,
    amountEgp: string,
  ): Promise<TopUpView> {
    if (actor.actorType !== 'CUSTOMER') {
      throw new ForbiddenException('Card top-up is for customers');
    }
    if (!request.card) {
      throw new BadRequestException('card is required for CARD top-ups');
    }
    if (request.customerId) {
      throw new BadRequestException('customerId is only valid for AGENT_CASH');
    }

    const now = new Date();
    // Tx C-A: claim before any external charge. A completed result replays
    // before any wallet-state precheck, so a later freeze cannot turn a
    // successful top-up into a 422. Prechecks only run when we would charge.
    const claimed = await withTransactionRetry(() =>
      this.uow.run(async (tx) => {
        const record = (await this.claim(tx, key, payloadHash, now)).record;
        if (record.status === 'COMPLETED') return record;

        const target = await this.topUps.findWallet(walletId, tx);
        if (!target) throw new NotFoundException('Wallet not found');
        if (target.wallet.customerId !== actor.actorId) {
          throw new ForbiddenException('Wallet does not belong to the caller');
        }
        if (target.wallet.accountStatus === 'FROZEN' || target.ownerStatus === 'BLOCKED') {
          throw new UnprocessableEntityException('ACCOUNT_BLOCKED');
        }
        if (!target.ledgerAccount) {
          throw new ConflictException('Wallet has no ledger account');
        }
        return record;
      }),
    );

    const replayed = this.replayed(claimed);
    if (replayed) return replayed;

    const chargeKey = this.chargeKey(key);
    const outcome = await this.resolveCharge(
      chargeKey,
      request.card.token,
      request.card.last4,
      amountEgp,
    );

    if (outcome === 'DECLINED') {
      await this.decline(key, payloadHash);
      throw new UnprocessableEntityException('Card charge was declined');
    }
    if (outcome !== 'AUTHORIZED') {
      // UNKNOWN, PENDING and non-terminal NOT_FOUND keep the claim recoverable.
      throw new BadGatewayException('Card gateway outcome unknown; retry the same request');
    }

    const finalized = await withTransactionRetry(() =>
      this.uow.run((tx) =>
        this.finalizeCard(tx, walletId, actor, key, payloadHash, amountEgp, request.card!.last4),
      ),
    );
    if (finalized.kind === 'frozen') {
      throw new BadGatewayException('Card authorized but wallet frozen; recovery pending');
    }
    return finalized.view;
  }

  /**
   * Same charge key on every attempt. NOT_FOUND is only reissued because the
   * gateway contract declares it terminal (no record at all); UNKNOWN is never
   * treated as a failure.
   */
  private async resolveCharge(
    chargeKey: string,
    token: string,
    last4: string,
    amountEgp: string,
  ): Promise<CardGatewayOutcome> {
    const command = { chargeKey, token, last4, amountEgp, currency: 'EGP' as const };
    try {
      let outcome = await this.cards.charge(command);
      if (outcome === 'NOT_FOUND') {
        outcome = await this.cards.getStatus(chargeKey);
        if (outcome === 'NOT_FOUND') {
          // Terminal by contract; reissue outside any DB transaction, same key.
          outcome = await this.cards.charge(command);
        }
      }
      return outcome;
    } catch (error) {
      if (error instanceof CardGatewayPayloadMismatchError) {
        throw new ConflictException('Card charge key reused with a different payload');
      }
      throw new BadGatewayException('Card gateway unavailable');
    }
  }

  /** Tx C-D: definitive decline, no financial state. */
  private async decline(key: IdempotencyKey, payloadHash: string): Promise<void> {
    await withTransactionRetry(() =>
      this.uow.run(async (tx) => {
        const locked = await this.idempotency.lock(key, tx);
        if (!locked) throw new ConflictException('Idempotency record disappeared');
        if (locked.payloadHash !== payloadHash) {
          throw new ConflictException('Idempotency-Key reused with a different payload');
        }
        if (locked.status === 'COMPLETED') return;
        await this.idempotency.complete(key, 422, { message: 'Card charge was declined' }, tx);
      }),
    );
  }

  /** Tx C-B: lock, recheck, finalize money and idempotency together. */
  private async finalizeCard(
    tx: Prisma.TransactionClient,
    walletId: string,
    actor: ActorContext,
    key: IdempotencyKey,
    payloadHash: string,
    amountEgp: string,
    last4: string,
  ): Promise<CardFinalize> {
    const now = new Date();
    const locked = await this.idempotency.lock(key, tx);
    if (!locked) throw new ConflictException('Idempotency record disappeared');
    if (locked.payloadHash !== payloadHash) {
      throw new ConflictException('Idempotency-Key reused with a different payload');
    }
    const replayed = this.replayed(locked);
    if (replayed) return { kind: 'credited', view: replayed };

    const target = await this.topUps.lockWallet(walletId, tx);
    if (!target) throw new NotFoundException('Wallet not found');
    if (target.wallet.customerId !== actor.actorId) {
      throw new ForbiddenException('Wallet does not belong to the caller');
    }

    if (target.wallet.accountStatus === 'FROZEN') {
      // The capture cannot be undone by S2. Keep the claim IN_FLIGHT for an
      // authorized-capture recovery and record the fact exactly once.
      if (!(await this.topUps.frozenNoticeExists(locked.idempotencyId, tx))) {
        const audit = await this.audit.append(
          {
            actorType: 'CUSTOMER',
            actorId: actor.actorId,
            actorLabel: 'customer:card-topup',
            action: 'WALLET_TOPUP_AUTHORIZED_NOT_CREDITED',
            entityType: 'WALLET',
            entityId: walletId,
            reason: `frozen wallet; idempotency:${locked.idempotencyId}`,
            occurredAt: now,
          },
          tx,
        );
        await this.outbox.append(
          {
            eventType: 'WalletTopUpAuthorizedNotCredited',
            aggregateType: 'WalletTopUp',
            aggregateId: locked.idempotencyId,
            payload: {
              idempotencyId: locked.idempotencyId,
              walletId,
              amountEgp,
              reason: 'WALLET_FROZEN',
              auditId: audit.auditId,
              occurredAt: now.toISOString(),
            },
            occurredAt: now,
          },
          tx,
        );
      }
      return { kind: 'frozen' };
    }

    const account = target.ledgerAccount;
    if (!account) throw new ConflictException('Wallet has no ledger account');
    if (account.accountStatus === 'CLOSED') {
      throw new ConflictException('Wallet ledger account is closed');
    }
    const projection = await this.ensureProjection(walletId, target.projection, tx);
    const clearing = await this.ledger.ensureCardClearingAccount(tx);
    const topUpId = randomUUID();

    const audit = await this.audit.append(
      {
        actorType: 'CUSTOMER',
        actorId: actor.actorId,
        actorLabel: 'customer:card-topup',
        action: 'WALLET_TOPUP',
        entityType: 'WALLET',
        entityId: walletId,
        reason: `card ending ${last4}${
          target.ownerStatus === 'BLOCKED' ? '; owner blocked after authorization' : ''
        }`,
        occurredAt: now,
      },
      tx,
    );

    const posted = await this.ledger.postTopUp(
      {
        reference: `TOPUP:${topUpId}`,
        amountEgp,
        actorType: 'CUSTOMER',
        actorId: actor.actorId,
        auditId: audit.auditId,
        occurredAt: now,
        debitLedgerAccountId: clearing.ledgerAccountId,
        creditLedgerAccountId: account.ledgerAccountId,
      },
      tx,
    );

    const topUp = await this.topUps.createTopUp(
      {
        topUpId,
        walletId,
        source: 'CARD',
        amountEgp,
        ledgerTransactionId: posted.transactionId,
        createdAt: now,
      },
      tx,
    );

    await this.topUps.upsertProjection(
      walletId,
      {
        availableEgp: projection.availableEgp.add(new Prisma.Decimal(amountEgp)),
        heldEgp: projection.heldEgp,
        sourcePosition: posted.creditSequenceNo,
        rebuiltAt: now,
      },
      tx,
    );

    const view = this.view(topUp);
    await this.outbox.append(
      {
        eventType: 'WalletToppedUp',
        aggregateType: 'Wallet',
        aggregateId: walletId,
        payload: {
          ...view,
          walletId,
          auditId: audit.auditId,
          occurredAt: now.toISOString(),
        },
        occurredAt: now,
      },
      tx,
    );
    await this.idempotency.complete(key, 201, view as unknown as Prisma.InputJsonValue, tx);
    return { kind: 'credited', view };
  }

  // ----------------------------------------------------------- AGENT_CASH

  private async agentCashTopUp(
    walletId: string,
    request: TopUpRequestDto,
    actor: ActorContext,
    key: IdempotencyKey,
    payloadHash: string,
    amountEgp: string,
  ): Promise<TopUpView> {
    if (actor.actorType !== 'AGENT') {
      throw new ForbiddenException('Agent cash top-up is for agents');
    }
    if (!request.customerId) {
      throw new BadRequestException('customerId is required for AGENT_CASH top-ups');
    }
    if (request.card) {
      throw new BadRequestException('card is only valid for CARD top-ups');
    }

    return withTransactionRetry(() =>
      this.uow.run(async (tx) => {
        const now = new Date();
        const claim = await this.claim(tx, key, payloadHash, now);
        const replayed = this.replayed(claim.record);
        if (replayed) return replayed;
        if (!claim.claimed && claim.record.status === 'IN_FLIGHT') {
          // A visible IN_FLIGHT row in a one-transaction flow means an earlier
          // writer did not finish; never silently double-debit.
          throw new ConflictException('Top-up already in progress');
        }

        const target = await this.topUps.lockWallet(walletId, tx);
        if (!target) throw new NotFoundException('Wallet not found');
        if (target.wallet.customerId !== request.customerId) {
          throw new NotFoundException('Wallet does not belong to the customer');
        }
        if (target.wallet.accountStatus === 'FROZEN' || target.ownerStatus === 'BLOCKED') {
          throw new UnprocessableEntityException('ACCOUNT_BLOCKED');
        }

        const float = await this.topUps.lockAgentFloat(actor.actorId, tx);
        if (!float) throw new NotFoundException('Agent float wallet not found');
        if (float.agent.accountStatus === 'BLOCKED' || float.wallet.accountStatus === 'FROZEN') {
          throw new UnprocessableEntityException('ACCOUNT_BLOCKED');
        }
        if (!float.ledgerAccount || !target.ledgerAccount) {
          throw new ConflictException('Wallet has no ledger account');
        }
        if (
          float.ledgerAccount.accountStatus === 'CLOSED' ||
          target.ledgerAccount.accountStatus === 'CLOSED'
        ) {
          throw new ConflictException('Wallet ledger account is closed');
        }

        const floatProjection = await this.ensureProjection(
          float.wallet.walletId,
          float.projection,
          tx,
        );
        const targetProjection = await this.ensureProjection(walletId, target.projection, tx);
        if (floatProjection.availableEgp.lessThan(new Prisma.Decimal(amountEgp))) {
          throw new UnprocessableEntityException('INSUFFICIENT_FUNDS');
        }

        const topUpId = randomUUID();
        const audit = await this.audit.append(
          {
            actorType: 'AGENT',
            actorId: actor.actorId,
            actorLabel: 'agent:cash-topup',
            action: 'WALLET_TOPUP',
            entityType: 'WALLET',
            entityId: walletId,
            reason: `agent cash; customer:${request.customerId}`,
            occurredAt: now,
          },
          tx,
        );

        const posted = await this.ledger.postTopUp(
          {
            reference: `TOPUP:${topUpId}`,
            amountEgp,
            actorType: 'AGENT',
            actorId: actor.actorId,
            auditId: audit.auditId,
            occurredAt: now,
            debitLedgerAccountId: float.ledgerAccount.ledgerAccountId,
            creditLedgerAccountId: target.ledgerAccount.ledgerAccountId,
          },
          tx,
        );

        const topUp = await this.topUps.createTopUp(
          {
            topUpId,
            walletId,
            source: 'AGENT_CASH',
            amountEgp,
            ledgerTransactionId: posted.transactionId,
            createdAt: now,
          },
          tx,
        );

        await this.topUps.upsertProjection(
          float.wallet.walletId,
          {
            availableEgp: floatProjection.availableEgp.sub(new Prisma.Decimal(amountEgp)),
            heldEgp: floatProjection.heldEgp,
            sourcePosition: posted.debitSequenceNo,
            rebuiltAt: now,
          },
          tx,
        );
        await this.topUps.upsertProjection(
          walletId,
          {
            availableEgp: targetProjection.availableEgp.add(new Prisma.Decimal(amountEgp)),
            heldEgp: targetProjection.heldEgp,
            sourcePosition: posted.creditSequenceNo,
            rebuiltAt: now,
          },
          tx,
        );

        const view = this.view(topUp);
        await this.outbox.append(
          {
            eventType: 'WalletToppedUp',
            aggregateType: 'Wallet',
            aggregateId: walletId,
            payload: {
              ...view,
              walletId,
              agentId: actor.actorId,
              auditId: audit.auditId,
              occurredAt: now.toISOString(),
            },
            occurredAt: now,
          },
          tx,
        );
        await this.idempotency.complete(key, 201, view as unknown as Prisma.InputJsonValue, tx);
        return view;
      }),
    );
  }

  // --------------------------------------------------------------- shared

  private async ensureProjection(
    walletId: string,
    projection: WalletBalanceProjection | null,
    tx: Prisma.TransactionClient,
  ): Promise<WalletBalanceProjection> {
    if (projection) return projection;
    const derived = await this.ledger.getBalances(walletId, tx);
    return this.topUps.upsertProjection(
      walletId,
      {
        availableEgp: new Prisma.Decimal(derived.availableEgp),
        heldEgp: new Prisma.Decimal(derived.heldEgp),
        sourcePosition: derived.sourcePosition,
        rebuiltAt: derived.rebuiltAt,
      },
      tx,
    );
  }

  private view(topUp: TopUp): TopUpView {
    return {
      topUpId: topUp.topUpId,
      amountEgp: topUp.amountEgp.toFixed(2),
      source: topUp.source,
      ledgerTransactionId: topUp.ledgerTransactionId,
      createdAt: topUp.createdAt.toISOString(),
    };
  }
}
