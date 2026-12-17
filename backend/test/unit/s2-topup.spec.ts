import { randomUUID } from 'node:crypto';
import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  Agent,
  IdempotencyRecord,
  LedgerAccount,
  TopUp,
  Wallet,
  WalletBalanceProjection,
} from '@prisma/client';
import { TopUpService } from '../../apps/s2-account-ledger/src/account-ledger/top-up-service.service';
import { dec, TestDecimal } from '../harness/test-decimal';
import { RegistrationUnitOfWork } from '../../apps/s2-account-ledger/src/account-ledger/ports/registration-unit-of-work.port';
import {
  ClaimIdempotencyInput,
  IdempotencyClaim,
  IdempotencyKey,
  IdempotencyRecordRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/idempotency-record.repository';
import {
  DerivedBalance,
  LedgerRepository,
  PostTopUpInput,
  PostedTopUp,
  WalletLinePage,
  WalletLinesQuery,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/ledger.repository';
import {
  CreateTopUpInput,
  LockedAgentFloat,
  LockedWallet,
  ProjectionValues,
  TopUpRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/top-up.repository';
import {
  CardChargeCommand,
  CardGatewayOutcome,
  CardGatewayPayloadMismatchError,
  CardGatewayPort,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/card-gateway.port';
import {
  S2AuditRecordInput,
  S2AuditRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/registration-audit.repository';
import {
  S2OutboxEventRepository,
  S2OutboxRecord,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/outbox-event.repository';

const TX = {} as Prisma.TransactionClient;
const IDEMPOTENCY_KEY = 'topup-key-1';

/** Runs transactions one at a time, like row locks on one wallet. */
class SerialUnitOfWork extends RegistrationUnitOfWork {
  failOnCall: number | null = null;
  retryableOnce?: string;
  calls = 0;
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const result = this.tail.then(() => {
      this.calls += 1;
      if (this.retryableOnce) {
        const code = this.retryableOnce;
        this.retryableOnce = undefined;
        throw Object.assign(new Error('transient'), { code });
      }
      if (this.failOnCall === this.calls) {
        this.failOnCall = null;
        throw new Error('process crashed before finalize');
      }
      return work(TX);
    });
    this.tail = result.catch(() => undefined);
    return result as Promise<T>;
  }
}

const keyOf = (key: IdempotencyKey) => `${key.actorType}|${key.actorId}|${key.endpoint}|${key.key}`;

class FakeIdempotency extends IdempotencyRecordRepository {
  readonly rows = new Map<string, IdempotencyRecord>();

  async claim(input: ClaimIdempotencyInput): Promise<IdempotencyClaim> {
    const existing = this.rows.get(keyOf(input));
    if (existing) {
      return {
        record: existing,
        claimed: false,
        payloadHashMatches: existing.payloadHash === input.payloadHash,
      };
    }
    const record = {
      idempotencyId: input.idempotencyId,
      actorType: input.actorType,
      actorId: input.actorId,
      endpoint: input.endpoint,
      idempotencyKey: input.key,
      payloadHash: input.payloadHash,
      responseSnapshot: null,
      responseStatus: null,
      status: 'IN_FLIGHT',
      startedAt: input.startedAt,
      completedAt: null,
      retentionUntil: input.retentionUntil,
    } as IdempotencyRecord;
    this.rows.set(keyOf(input), record);
    return { record, claimed: true, payloadHashMatches: true };
  }

  async lock(key: IdempotencyKey) {
    return this.rows.get(keyOf(key)) ?? null;
  }

  async find(key: IdempotencyKey) {
    return this.rows.get(keyOf(key)) ?? null;
  }

  async complete(
    key: IdempotencyKey,
    responseStatus: number,
    responseSnapshot: Prisma.InputJsonValue,
  ) {
    const record = this.rows.get(keyOf(key));
    if (!record) throw new Error('missing idempotency row');
    if (record.status === 'IN_FLIGHT') {
      record.status = 'COMPLETED';
      record.responseStatus = responseStatus;
      record.responseSnapshot = responseSnapshot;
      record.completedAt = new Date();
    }
    return record;
  }

  get(key: string): IdempotencyRecord {
    const record = [...this.rows.values()].find((row) => row.idempotencyKey === key);
    if (!record) throw new Error('missing idempotency row');
    return record;
  }
}

class FakeLedger extends LedgerRepository {
  readonly accounts = new Map<string, LedgerAccount>();
  readonly posted: PostedTopUp[] = [];
  private readonly lines: Array<{
    ledgerAccountId: string;
    direction: 'DEBIT' | 'CREDIT';
    amountEgp: TestDecimal;
    sequenceNo: bigint;
  }> = [];
  private sequence = 100n;
  private clearing?: LedgerAccount;

  addAccount(walletId: string, accountType: LedgerAccount['accountType'] = 'CUSTOMER_WALLET') {
    const account = {
      ledgerAccountId: randomUUID(),
      accountCode: `WL-${walletId}`,
      accountType,
      walletId,
      currency: 'EGP',
      accountStatus: 'ACTIVE',
    } as LedgerAccount;
    this.accounts.set(walletId, account);
    return account;
  }

  async findWalletAccount(walletId: string) {
    return this.accounts.get(walletId) ?? null;
  }

  async ensureCardClearingAccount() {
    this.clearing ??= {
      ledgerAccountId: randomUUID(),
      accountCode: 'CLEARING:CARD:EGP',
      accountType: 'CLEARING',
      walletId: null,
      currency: 'EGP',
      accountStatus: 'ACTIVE',
    } as LedgerAccount;
    return this.clearing;
  }

  async postTopUp(input: PostTopUpInput): Promise<PostedTopUp> {
    const amount = dec(input.amountEgp);
    const debitSequenceNo = ++this.sequence;
    const creditSequenceNo = ++this.sequence;
    this.lines.push({
      ledgerAccountId: input.debitLedgerAccountId,
      direction: 'DEBIT',
      amountEgp: amount,
      sequenceNo: debitSequenceNo,
    });
    this.lines.push({
      ledgerAccountId: input.creditLedgerAccountId,
      direction: 'CREDIT',
      amountEgp: amount,
      sequenceNo: creditSequenceNo,
    });
    const posted: PostedTopUp = {
      transactionId: randomUUID(),
      debitLineId: randomUUID(),
      debitSequenceNo,
      creditLineId: randomUUID(),
      creditSequenceNo,
    };
    this.posted.push(posted);
    return posted;
  }

  async getBalances(walletId: string): Promise<DerivedBalance> {
    const account = this.accounts.get(walletId);
    let available = dec(0);
    let sourcePosition = 0n;
    for (const line of this.lines) {
      if (line.ledgerAccountId !== account?.ledgerAccountId) continue;
      sourcePosition = line.sequenceNo;
      available =
        line.direction === 'CREDIT' ? available.add(line.amountEgp) : available.sub(line.amountEgp);
    }
    return {
      availableEgp: available.toFixed(2),
      heldEgp: '0.00',
      sourcePosition,
      rebuiltAt: new Date(),
    };
  }

  async listWalletLines(_query: WalletLinesQuery): Promise<WalletLinePage> {
    return { items: [], nextCursor: null };
  }
}

class FakeTopUps extends TopUpRepository {
  readonly wallets = new Map<string, LockedWallet>();
  readonly agents = new Map<string, LockedAgentFloat>();
  readonly topUps = new Map<string, TopUp>();

  constructor(
    private readonly audit: FakeAudit,
    private readonly outbox: FakeOutbox,
  ) {
    super();
  }

  seedWallet(
    options: {
      walletId?: string;
      customerId?: string;
      agentId?: string;
      walletType?: Wallet['walletType'];
      status?: Wallet['accountStatus'];
      ownerStatus?: 'ACTIVE' | 'BLOCKED';
      available?: string;
    } = {},
  ): LockedWallet {
    const walletId = options.walletId ?? randomUUID();
    const wallet = {
      walletId,
      customerId: options.customerId ?? (options.agentId ? null : randomUUID()),
      agentId: options.agentId ?? null,
      walletType: options.walletType ?? 'CUSTOMER_WALLET',
      currency: 'EGP',
      accountStatus: options.status ?? 'ACTIVE',
      createdAt: new Date(),
      rowVersion: 0,
    } as Wallet;
    const projection = {
      walletId,
      availableEgp: dec(options.available ?? '100.00'),
      heldEgp: dec(0),
      sourcePosition: 0n,
      rebuiltAt: new Date(),
    } as WalletBalanceProjection;
    const locked: LockedWallet = {
      wallet,
      ownerStatus: options.ownerStatus ?? 'ACTIVE',
      ledgerAccount: { ledgerAccountId: randomUUID() } as LedgerAccount,
      projection,
    };
    this.wallets.set(walletId, locked);
    return locked;
  }

  seedAgent(
    options: { agentId?: string; available?: string; status?: Agent['accountStatus'] } = {},
  ) {
    const agentId = options.agentId ?? randomUUID();
    const agent = {
      agentId,
      terminalId: `T-${agentId.slice(0, 8)}`,
      businessName: 'Agent',
      phone: '01000000000',
      accountStatus: options.status ?? 'ACTIVE',
      createdAt: new Date(),
    } as Agent;
    const walletId = randomUUID();
    const locked: LockedAgentFloat = {
      agent,
      wallet: {
        walletId,
        agentId,
        customerId: null,
        walletType: 'AGENT_FLOAT',
        currency: 'EGP',
        accountStatus: 'ACTIVE',
        createdAt: new Date(),
        rowVersion: 0,
      } as Wallet,
      ledgerAccount: { ledgerAccountId: randomUUID() } as LedgerAccount,
      projection: {
        walletId,
        availableEgp: dec(options.available ?? '1000.00'),
        heldEgp: dec(0),
        sourcePosition: 0n,
        rebuiltAt: new Date(),
      } as WalletBalanceProjection,
    };
    this.agents.set(agentId, locked);
    return locked;
  }

  async findWallet(walletId: string) {
    return this.wallets.get(walletId) ?? null;
  }
  async lockWallet(walletId: string) {
    return this.wallets.get(walletId) ?? null;
  }
  async lockAgentFloat(agentId: string) {
    return this.agents.get(agentId) ?? null;
  }
  async upsertProjection(walletId: string, values: ProjectionValues) {
    const holder =
      this.wallets.get(walletId) ??
      [...this.agents.values()].find((entry) => entry.wallet.walletId === walletId);
    if (!holder) throw new Error('missing wallet');
    const projection = {
      walletId,
      ...values,
    } as WalletBalanceProjection;
    holder.projection = projection;
    return projection;
  }
  async createTopUp(input: CreateTopUpInput) {
    const topUp = {
      topUpId: input.topUpId,
      walletId: input.walletId,
      source: input.source,
      amountEgp: dec(input.amountEgp),
      ledgerTransactionId: input.ledgerTransactionId,
      createdAt: input.createdAt,
    } as TopUp;
    this.topUps.set(topUp.topUpId, topUp);
    return topUp;
  }
  async findTopUpByLedgerTransaction(ledgerTransactionId: string) {
    return (
      [...this.topUps.values()].find((row) => row.ledgerTransactionId === ledgerTransactionId) ??
      null
    );
  }
  async frozenNoticeExists(idempotencyId: string) {
    return (
      this.audit.rows.some(
        (row) =>
          row.action === 'WALLET_TOPUP_AUTHORIZED_NOT_CREDITED' &&
          row.reason?.includes(idempotencyId),
      ) &&
      this.outbox.rows.some(
        (row) =>
          row.eventType === 'WalletTopUpAuthorizedNotCredited' && row.aggregateId === idempotencyId,
      )
    );
  }
}

class FakeCards extends CardGatewayPort {
  readonly charges: CardChargeCommand[] = [];
  readonly statusChecks: string[] = [];
  chargeOutcomes: CardGatewayOutcome[] = [];
  statusOutcomes: CardGatewayOutcome[] = [];
  private readonly bound = new Map<string, string>();

  async charge(command: CardChargeCommand): Promise<CardGatewayOutcome> {
    this.charges.push(command);
    const payload = `${command.token}|${command.amountEgp}`;
    const existing = this.bound.get(command.chargeKey);
    if (existing && existing !== payload) throw new CardGatewayPayloadMismatchError();
    this.bound.set(command.chargeKey, payload);
    return this.chargeOutcomes.shift() ?? 'AUTHORIZED';
  }

  async getStatus(chargeKey: string): Promise<CardGatewayOutcome> {
    this.statusChecks.push(chargeKey);
    return this.statusOutcomes.shift() ?? 'NOT_FOUND';
  }
}

class FakeAudit extends S2AuditRepository {
  readonly rows: S2AuditRecordInput[] = [];
  async append(input: S2AuditRecordInput) {
    this.rows.push(input);
    return { auditId: randomUUID(), ...input } as never;
  }
}

class FakeOutbox extends S2OutboxEventRepository {
  readonly rows: S2OutboxRecord[] = [];
  async append(input: S2OutboxRecord) {
    this.rows.push(input);
    return { eventId: randomUUID(), ...input } as never;
  }
}

const customerActor = (customerId: string) => ({
  actorId: customerId,
  actorType: 'CUSTOMER' as const,
  roles: [],
});

const agentActor = (agentId: string) => ({
  actorId: agentId,
  actorType: 'AGENT' as const,
  roles: [],
});

function build() {
  const audit = new FakeAudit();
  const outbox = new FakeOutbox();
  const topUps = new FakeTopUps(audit, outbox);
  const idempotency = new FakeIdempotency();
  const ledger = new FakeLedger();
  const cards = new FakeCards();
  const uow = new SerialUnitOfWork();
  const service = new TopUpService(uow, idempotency, ledger, topUps, cards, audit, outbox);
  return { service, uow, audit, outbox, topUps, idempotency, ledger, cards };
}

function cardRequest(overrides: Record<string, unknown> = {}) {
  return {
    source: 'CARD' as const,
    amountEgp: '50.00',
    card: { token: 'tok_1', last4: '4242' },
    ...overrides,
  };
}

describe('S2-WALLET-05 - topUpWallet', () => {
  it('S2-WALLET-05 - a card authorization credits the wallet atomically', async () => {
    const h = build();
    const target = h.topUps.seedWallet({ available: '10.00' });
    h.ledger.addAccount(target.wallet.walletId);

    const view = await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      customerActor(target.wallet.customerId!),
    );

    expect(view.amountEgp).toBe('50.00');
    expect(view.source).toBe('CARD');
    expect(h.ledger.posted).toHaveLength(1);
    expect(h.topUps.topUps.size).toBe(1);
    expect(h.topUps.wallets.get(target.wallet.walletId)?.projection?.availableEgp.toFixed(2)).toBe(
      '60.00',
    );
    expect(h.audit.rows.map((row) => row.action)).toEqual(['WALLET_TOPUP']);
    expect(h.outbox.rows.map((row) => row.eventType)).toEqual(['WalletToppedUp']);
    expect(h.idempotency.get(IDEMPOTENCY_KEY)).toMatchObject({
      status: 'COMPLETED',
      responseStatus: 201,
    });
  });

  it('S2-WALLET-05 - the same key and payload replays without a second charge or credit', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    const actor = customerActor(target.wallet.customerId!);

    const first = await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      actor,
    );
    const second = await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      actor,
    );

    expect(second).toEqual(first);
    expect(h.cards.charges).toHaveLength(1);
    expect(h.ledger.posted).toHaveLength(1);
    expect(h.topUps.topUps.size).toBe(1);
    expect(h.outbox.rows).toHaveLength(1);
  });

  it('S2-WALLET-05 - the same key with a different payload is 409 and never charges', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    const actor = customerActor(target.wallet.customerId!);
    await h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor);

    await expect(
      h.service.topUp(
        target.wallet.walletId,
        cardRequest({ amountEgp: '60.00' }),
        IDEMPOTENCY_KEY,
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(h.cards.charges).toHaveLength(1);
  });

  it('S2-WALLET-05 - an UNKNOWN gateway outcome is 502, no credit and recoverable', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    h.cards.chargeOutcomes = ['UNKNOWN'];

    await expect(
      h.service.topUp(
        target.wallet.walletId,
        cardRequest(),
        IDEMPOTENCY_KEY,
        customerActor(target.wallet.customerId!),
      ),
    ).rejects.toBeInstanceOf(BadGatewayException);

    expect(h.ledger.posted).toHaveLength(0);
    expect(h.topUps.wallets.get(target.wallet.walletId)?.projection?.availableEgp.toFixed(2)).toBe(
      '100.00',
    );
    expect(h.idempotency.get(IDEMPOTENCY_KEY).status).toBe('IN_FLIGHT');
  });

  it('S2-WALLET-05 - PENDING is inconclusive and keeps the claim', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.cards.chargeOutcomes = ['PENDING'];

    await expect(
      h.service.topUp(
        target.wallet.walletId,
        cardRequest(),
        IDEMPOTENCY_KEY,
        customerActor(target.wallet.customerId!),
      ),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(h.idempotency.get(IDEMPOTENCY_KEY).status).toBe('IN_FLIGHT');
  });

  it('S2-WALLET-05 - NOT_FOUND is re-queried and reissued only with the same chargeKey', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    h.cards.chargeOutcomes = ['NOT_FOUND', 'AUTHORIZED'];
    h.cards.statusOutcomes = ['NOT_FOUND'];

    await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      customerActor(target.wallet.customerId!),
    );

    expect(h.cards.charges).toHaveLength(2);
    expect(new Set(h.cards.charges.map((charge) => charge.chargeKey)).size).toBe(1);
    expect(h.cards.statusChecks[0]).toBe(h.cards.charges[0].chargeKey);
    expect(h.ledger.posted).toHaveLength(1);
  });

  it('S2-WALLET-05 - NOT_FOUND with an AUTHORIZED status does not reissue', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    h.cards.chargeOutcomes = ['NOT_FOUND'];
    h.cards.statusOutcomes = ['AUTHORIZED'];

    await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      customerActor(target.wallet.customerId!),
    );

    expect(h.cards.charges).toHaveLength(1);
    expect(h.ledger.posted).toHaveLength(1);
  });

  it('S2-WALLET-05 - a declined card completes Tx C-D with 422 and no financial state', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.cards.chargeOutcomes = ['DECLINED'];
    const actor = customerActor(target.wallet.customerId!);

    await expect(
      h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(h.ledger.posted).toHaveLength(0);
    expect(h.topUps.topUps.size).toBe(0);
    expect(h.idempotency.get(IDEMPOTENCY_KEY)).toMatchObject({
      status: 'COMPLETED',
      responseStatus: 422,
    });

    await expect(
      h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor),
    ).rejects.toMatchObject({ status: 422 });
    expect(h.cards.charges).toHaveLength(1);
  });

  it('S2-WALLET-05 - a FROZEN wallet after authorization is not credited and is recorded once', async () => {
    const h = build();
    const target = h.topUps.seedWallet({ available: '10.00' });
    h.ledger.addAccount(target.wallet.walletId);
    const actor = customerActor(target.wallet.customerId!);
    h.cards.chargeOutcomes = ['AUTHORIZED'];

    // Freeze between Tx C-A and Tx C-B by flipping the row after the precheck.
    const originalLock = h.topUps.lockWallet.bind(h.topUps);
    h.topUps.lockWallet = async (walletId: string) => {
      const locked = await originalLock(walletId);
      if (locked) locked.wallet.accountStatus = 'FROZEN';
      return locked;
    };

    await expect(
      h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor),
    ).rejects.toBeInstanceOf(BadGatewayException);
    // A second attempt while still frozen is rejected before the gateway.
    await expect(
      h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(h.ledger.posted).toHaveLength(0);
    expect(h.topUps.wallets.get(target.wallet.walletId)?.projection?.availableEgp.toFixed(2)).toBe(
      '10.00',
    );
    expect(h.audit.rows).toHaveLength(1);
    expect(h.outbox.rows).toHaveLength(1);
    expect(h.idempotency.get(IDEMPOTENCY_KEY).status).toBe('IN_FLIGHT');
  });

  it('S2-WALLET-05 - a BLOCKED owner after authorization is still credited and audited', async () => {
    const h = build();
    const target = h.topUps.seedWallet({ ownerStatus: 'ACTIVE' });
    h.ledger.addAccount(target.wallet.walletId);
    const actor = customerActor(target.wallet.customerId!);
    const originalLock = h.topUps.lockWallet.bind(h.topUps);
    h.topUps.lockWallet = async (walletId: string) => {
      const locked = await originalLock(walletId);
      if (locked) locked.ownerStatus = 'BLOCKED';
      return locked;
    };

    await h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor);

    expect(h.ledger.posted).toHaveLength(1);
    expect(h.audit.rows[0].reason).toContain('owner blocked after authorization');
  });

  it('S2-WALLET-05 - a FROZEN wallet is rejected before the card is charged', async () => {
    const h = build();
    const target = h.topUps.seedWallet({ status: 'FROZEN' });

    await expect(
      h.service.topUp(
        target.wallet.walletId,
        cardRequest(),
        IDEMPOTENCY_KEY,
        customerActor(target.wallet.customerId!),
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(h.cards.charges).toHaveLength(0);
  });

  it('S2-WALLET-05 - a completed top-up replays before the wallet-state precheck', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    const actor = customerActor(target.wallet.customerId!);

    const first = await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      actor,
    );
    target.wallet.accountStatus = 'FROZEN';

    const second = await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      actor,
    );

    expect(second).toEqual(first);
    expect(h.cards.charges).toHaveLength(1);
    expect(h.ledger.posted).toHaveLength(1);
  });

  it('S2-WALLET-05 - rejects an Idempotency-Key outside 8..120 characters', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    const actor = customerActor(target.wallet.customerId!);

    await expect(
      h.service.topUp(target.wallet.walletId, cardRequest(), '1234567', actor),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      h.service.topUp(target.wallet.walletId, cardRequest(), 'x'.repeat(121), actor),
    ).rejects.toMatchObject({ status: 400 });
    expect(h.cards.charges).toHaveLength(0);
  });

  it('S2-WALLET-05 - retries a retryable transaction conflict', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    h.uow.retryableOnce = '40001';

    await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      customerActor(target.wallet.customerId!),
    );

    expect(h.topUps.topUps.size).toBe(1);
    expect(h.uow.calls).toBe(3);
  });

  it('S2-WALLET-05 - a crash after authorization recovers through getStatus and credits once', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    const actor = customerActor(target.wallet.customerId!);
    h.cards.chargeOutcomes = ['AUTHORIZED'];
    h.uow.failOnCall = 2; // Tx C-A is 1; crash before Tx C-B

    await expect(
      h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor),
    ).rejects.toThrow('process crashed before finalize');
    expect(h.idempotency.get(IDEMPOTENCY_KEY).status).toBe('IN_FLIGHT');
    expect(h.ledger.posted).toHaveLength(0);

    h.cards.chargeOutcomes = ['NOT_FOUND'];
    h.cards.statusOutcomes = ['AUTHORIZED'];
    const view = await h.service.topUp(
      target.wallet.walletId,
      cardRequest(),
      IDEMPOTENCY_KEY,
      actor,
    );

    expect(view.topUpId).toBeDefined();
    expect(h.ledger.posted).toHaveLength(1);
    expect(h.topUps.topUps.size).toBe(1);
  });

  it('S2-WALLET-05 - concurrent requests with one key credit exactly once', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    const actor = customerActor(target.wallet.customerId!);

    const [a, b] = await Promise.all([
      h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor),
      h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, actor),
    ]);

    expect(a).toEqual(b);
    expect(h.ledger.posted).toHaveLength(1);
    expect(h.topUps.topUps.size).toBe(1);
    expect(h.outbox.rows).toHaveLength(1);
  });

  it('S2-WALLET-05 - another customer cannot top up someone else wallet', async () => {
    const h = build();
    const target = h.topUps.seedWallet();

    await expect(
      h.service.topUp(
        target.wallet.walletId,
        cardRequest(),
        IDEMPOTENCY_KEY,
        customerActor(randomUUID()),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(h.cards.charges).toHaveLength(0);
  });

  it('S2-WALLET-05 - AGENT_CASH debits the agent float and credits the customer in one effect', async () => {
    const h = build();
    const float = h.topUps.seedAgent({ available: '1000.00' });
    const target = h.topUps.seedWallet({ available: '10.00' });

    const view = await h.service.topUp(
      target.wallet.walletId,
      { source: 'AGENT_CASH', amountEgp: '250.00', customerId: target.wallet.customerId! },
      IDEMPOTENCY_KEY,
      agentActor(float.agent.agentId),
    );

    expect(view.source).toBe('AGENT_CASH');
    expect(float.projection?.availableEgp.toFixed(2)).toBe('750.00');
    expect(h.topUps.wallets.get(target.wallet.walletId)?.projection?.availableEgp.toFixed(2)).toBe(
      '260.00',
    );
    expect(h.ledger.posted).toHaveLength(1);
    expect(h.audit.rows[0]).toMatchObject({ actorType: 'AGENT', action: 'WALLET_TOPUP' });
    expect(h.idempotency.get(IDEMPOTENCY_KEY).status).toBe('COMPLETED');
  });

  it('S2-WALLET-05 - AGENT_CASH with insufficient float is 422 and changes no balance', async () => {
    const h = build();
    const float = h.topUps.seedAgent({ available: '100.00' });
    const target = h.topUps.seedWallet({ available: '10.00' });

    await expect(
      h.service.topUp(
        target.wallet.walletId,
        { source: 'AGENT_CASH', amountEgp: '250.00', customerId: target.wallet.customerId! },
        IDEMPOTENCY_KEY,
        agentActor(float.agent.agentId),
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(float.projection?.availableEgp.toFixed(2)).toBe('100.00');
    expect(h.topUps.wallets.get(target.wallet.walletId)?.projection?.availableEgp.toFixed(2)).toBe(
      '10.00',
    );
    expect(h.ledger.posted).toHaveLength(0);
    expect(h.outbox.rows).toHaveLength(0);
  });

  it('S2-WALLET-05 - AGENT_CASH rejects a FROZEN target wallet', async () => {
    const h = build();
    const float = h.topUps.seedAgent();
    const target = h.topUps.seedWallet({ status: 'FROZEN' });

    await expect(
      h.service.topUp(
        target.wallet.walletId,
        { source: 'AGENT_CASH', amountEgp: '10.00', customerId: target.wallet.customerId! },
        IDEMPOTENCY_KEY,
        agentActor(float.agent.agentId),
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(h.ledger.posted).toHaveLength(0);
  });

  it('S2-WALLET-05 - AGENT_CASH duplicate key replays with one debit', async () => {
    const h = build();
    const float = h.topUps.seedAgent();
    const target = h.topUps.seedWallet();
    const actor = agentActor(float.agent.agentId);
    const request = {
      source: 'AGENT_CASH' as const,
      amountEgp: '10.00',
      customerId: target.wallet.customerId!,
    };

    const first = await h.service.topUp(target.wallet.walletId, request, IDEMPOTENCY_KEY, actor);
    const second = await h.service.topUp(target.wallet.walletId, request, IDEMPOTENCY_KEY, actor);

    expect(second).toEqual(first);
    expect(h.ledger.posted).toHaveLength(1);
    expect(h.topUps.topUps.size).toBe(1);
  });

  it('S2-WALLET-05 - concurrent AGENT_CASH requests with one key debit once', async () => {
    const h = build();
    const float = h.topUps.seedAgent({ available: '1000.00' });
    const target = h.topUps.seedWallet();
    const actor = agentActor(float.agent.agentId);
    const request = {
      source: 'AGENT_CASH' as const,
      amountEgp: '10.00',
      customerId: target.wallet.customerId!,
    };

    const [a, b] = await Promise.all([
      h.service.topUp(target.wallet.walletId, request, IDEMPOTENCY_KEY, actor),
      h.service.topUp(target.wallet.walletId, request, IDEMPOTENCY_KEY, actor),
    ]);

    expect(a).toEqual(b);
    expect(float.projection?.availableEgp.toFixed(2)).toBe('990.00');
    expect(h.ledger.posted).toHaveLength(1);
    expect(h.topUps.topUps.size).toBe(1);
  });

  it('S2-WALLET-05 - a card token is never written to audit or the stored result', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    h.ledger.addAccount(target.wallet.walletId);
    await h.service.topUp(
      target.wallet.walletId,
      cardRequest({ card: { token: 'tok_secret_value', last4: '4242' } }),
      IDEMPOTENCY_KEY,
      customerActor(target.wallet.customerId!),
    );

    expect(JSON.stringify(h.audit.rows)).not.toContain('tok_secret_value');
    expect(JSON.stringify(h.outbox.rows)).not.toContain('tok_secret_value');
    expect(JSON.stringify(h.idempotency.get(IDEMPOTENCY_KEY).responseSnapshot)).not.toContain(
      'tok_secret_value',
    );
    expect(h.audit.rows[0].reason).toContain('4242');
  });
});

describe('S2-WALLET-05 - idempotency edge cases', () => {
  it('S2-WALLET-05 - a missing Idempotency-Key is 400', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    await expect(
      h.service.topUp(
        target.wallet.walletId,
        cardRequest(),
        undefined,
        customerActor(target.wallet.customerId!),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('S2-WALLET-05 - a staff actor cannot top up', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    await expect(
      h.service.topUp(target.wallet.walletId, cardRequest(), IDEMPOTENCY_KEY, {
        actorId: randomUUID(),
        actorType: 'STAFF',
        roles: ['SUPPORT'],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S2-WALLET-05 - a zero amount is 400', async () => {
    const h = build();
    const target = h.topUps.seedWallet();
    await expect(
      h.service.topUp(
        target.wallet.walletId,
        cardRequest({ amountEgp: '0.00' }),
        IDEMPOTENCY_KEY,
        customerActor(target.wallet.customerId!),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
