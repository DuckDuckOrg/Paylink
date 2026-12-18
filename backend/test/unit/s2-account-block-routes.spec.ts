import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AccountBlock, IdempotencyRecord } from '@prisma/client';
import { AccountsWalletService } from '../../apps/s2-account-ledger/src/account-ledger/accounts-wallet.service';
import { AccountBlockService } from '../../apps/s2-account-ledger/src/account-ledger/account-block-service.service';
import {
  AccountBlockRepository,
  BlockAccountInput,
  BlockOutcome,
  UnblockAccountInput,
  UnblockOutcome,
} from '../../apps/s2-account-ledger/src/account-ledger/repositories/account-block.repository';
import { RegistrationUnitOfWork } from '../../apps/s2-account-ledger/src/account-ledger/ports/registration-unit-of-work.port';
import {
  ClaimIdempotencyInput,
  IdempotencyClaim,
  IdempotencyKey,
  IdempotencyRecordRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/idempotency-record.repository';
import { ActorContext } from '../../apps/s2-account-ledger/src/account-ledger/actor-context';
import type { RegistrationService } from '../../apps/s2-account-ledger/src/account-ledger/registration.service';
import type { UpgradeTierService } from '../../apps/s2-account-ledger/src/account-ledger/upgrade-tier.service';
import type { WalletService } from '../../apps/s2-account-ledger/src/account-ledger/wallet-service.service';
import type { TopUpService } from '../../apps/s2-account-ledger/src/account-ledger/top-up-service.service';
import type { CustomerService } from '../../apps/s2-account-ledger/src/account-ledger/customer-service.service';

const TX = {} as Prisma.TransactionClient;

class SerialUnitOfWork extends RegistrationUnitOfWork {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const result = this.tail.then(() => work(TX));
    this.tail = result.catch(() => undefined);
    return result;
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

  async complete(key: IdempotencyKey, status: number, snapshot: Prisma.InputJsonValue) {
    const record = this.rows.get(keyOf(key))!;
    if (record.status === 'IN_FLIGHT') {
      record.status = 'COMPLETED';
      record.responseStatus = status;
      record.responseSnapshot = snapshot;
      record.completedAt = new Date();
    }
    return record;
  }
}

class FakeBlockRepository extends AccountBlockRepository {
  blockCalls = 0;
  unblockCalls = 0;
  subjectType: 'CUSTOMER' | 'AGENT' | null = 'CUSTOMER';
  blockOutcome: BlockOutcome = {
    kind: 'blocked',
    block: { blockId: 'b-1', active: true, blockedUntil: null } as AccountBlock,
  };
  unblockOutcome: UnblockOutcome = {
    kind: 'unblocked',
    block: { blockId: 'b-1', active: false, blockedUntil: null } as AccountBlock,
  };

  async save(block: AccountBlock) {
    return block;
  }
  async findById() {
    return null;
  }
  async findMany() {
    return [];
  }
  async create() {
    throw new Error('not used');
  }
  async findActive() {
    return null;
  }
  async block(_input: BlockAccountInput, _tx?: Prisma.TransactionClient) {
    this.blockCalls += 1;
    return this.blockOutcome;
  }
  async unblock(_input: UnblockAccountInput, _tx?: Prisma.TransactionClient) {
    this.unblockCalls += 1;
    return this.unblockOutcome;
  }
  async resolveSubjectType() {
    return this.subjectType;
  }
}

const support = (): ActorContext => ({
  actorId: randomUUID(),
  actorType: 'STAFF',
  roles: ['SUPPORT'],
  sessionId: randomUUID(),
});

function build() {
  const blocks = new FakeBlockRepository();
  const idempotency = new FakeIdempotency();
  const service = new AccountsWalletService(
    {} as RegistrationService,
    {} as UpgradeTierService,
    {} as WalletService,
    {} as TopUpService,
    new AccountBlockService(blocks),
    {} as CustomerService,
    idempotency,
    new SerialUnitOfWork(),
  );
  return { service, blocks, idempotency };
}

const blockRequest = {
  subjectType: 'CUSTOMER' as const,
  reasonCode: 'FRAUD_REVIEW',
  reasonText: 'Customer reported unauthorized activity.',
};

describe('S2-WALLET-06/07 - public block and unblock', () => {
  it('S2-WALLET-06 - blocks the account and completes the idempotency record', async () => {
    const h = build();
    const accountId = randomUUID();

    const view = await h.service.blockAccount(accountId, blockRequest, 'key-0001', support());

    expect(view).toEqual({ blockId: 'b-1', active: true, blockedUntil: null });
    expect(h.blocks.blockCalls).toBe(1);
    expect([...h.idempotency.rows.values()][0]).toMatchObject({
      status: 'COMPLETED',
      responseStatus: 201,
    });
  });

  it('S2-WALLET-06 - stores and returns 201 on the first block and on replay', async () => {
    const h = build();
    const accountId = randomUUID();
    const actor = support();

    const first = await h.service.blockAccount(accountId, blockRequest, 'key-0001', actor);
    const record = [...h.idempotency.rows.values()][0];
    expect(record.responseStatus).toBe(201);

    const replay = await h.service.blockAccount(accountId, blockRequest, 'key-0001', actor);
    expect(replay).toEqual(first);
    expect(record.responseStatus).toBe(201);
  });

  it('S2-WALLET-07 - stores and returns 200 on the first unblock and on replay', async () => {
    const h = build();
    const accountId = randomUUID();
    const actor = support();

    const first = await h.service.unblockAccount(
      accountId,
      { reasonText: 'Review completed.' },
      'key-0002',
      actor,
    );
    const record = [...h.idempotency.rows.values()][0];
    expect(record.responseStatus).toBe(200);

    const replay = await h.service.unblockAccount(
      accountId,
      { reasonText: 'Review completed.' },
      'key-0002',
      actor,
    );
    expect(replay).toEqual(first);
    expect(record.responseStatus).toBe(200);
  });

  it('S2-WALLET-06 - the same key and payload replays without a second block', async () => {
    const h = build();
    const accountId = randomUUID();
    const actor = support();

    const first = await h.service.blockAccount(accountId, blockRequest, 'key-0001', actor);
    const second = await h.service.blockAccount(accountId, blockRequest, 'key-0001', actor);

    expect(second).toEqual(first);
    expect(h.blocks.blockCalls).toBe(1);
  });

  it('S2-WALLET-06 - concurrent requests with one key block once', async () => {
    const h = build();
    const accountId = randomUUID();
    const actor = support();

    const [a, b] = await Promise.all([
      h.service.blockAccount(accountId, blockRequest, 'key-0001', actor),
      h.service.blockAccount(accountId, blockRequest, 'key-0001', actor),
    ]);

    expect(a).toEqual(b);
    expect(h.blocks.blockCalls).toBe(1);
  });

  it('S2-WALLET-06 - the same key with a different payload is 409', async () => {
    const h = build();
    const accountId = randomUUID();
    const actor = support();
    await h.service.blockAccount(accountId, blockRequest, 'key-0001', actor);

    await expect(
      h.service.blockAccount(
        accountId,
        { ...blockRequest, reasonText: 'Different reason' },
        'key-0001',
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(h.blocks.blockCalls).toBe(1);
  });

  it('S2-WALLET-06 - a non-SUPPORT actor is 403', async () => {
    const h = build();
    await expect(
      h.service.blockAccount(randomUUID(), blockRequest, 'key-0001', {
        actorId: randomUUID(),
        actorType: 'CUSTOMER',
        roles: [],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S2-WALLET-06 - a missing Idempotency-Key is 400', async () => {
    const h = build();
    await expect(
      h.service.blockAccount(randomUUID(), blockRequest, undefined, support()),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('S2-WALLET-06 - an Idempotency-Key outside 8..120 is 400', async () => {
    const h = build();
    await expect(
      h.service.blockAccount(randomUUID(), blockRequest, '1234567', support()),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      h.service.blockAccount(randomUUID(), blockRequest, 'x'.repeat(121), support()),
    ).rejects.toMatchObject({ status: 400 });
    expect(h.blocks.blockCalls).toBe(0);
  });

  it('S2-WALLET-07 - unblocks by resolving the account subject type', async () => {
    const h = build();
    const accountId = randomUUID();

    const view = await h.service.unblockAccount(
      accountId,
      { reasonText: 'Review completed.' },
      'key-0002',
      support(),
    );

    expect(view).toEqual({ blockId: 'b-1', active: false, blockedUntil: null });
    expect(h.blocks.unblockCalls).toBe(1);
    expect([...h.idempotency.rows.values()][0]).toMatchObject({
      status: 'COMPLETED',
      responseStatus: 200,
    });
  });

  it('S2-WALLET-07 - an unknown account is 404', async () => {
    const h = build();
    h.blocks.subjectType = null;
    await expect(
      h.service.unblockAccount(
        randomUUID(),
        { reasonText: 'Review completed.' },
        'key-0002',
        support(),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('S2-WALLET-07 - replaying an unblock returns the stored view', async () => {
    const h = build();
    const accountId = randomUUID();
    const actor = support();
    const first = await h.service.unblockAccount(
      accountId,
      { reasonText: 'Review completed.' },
      'key-0002',
      actor,
    );
    const second = await h.service.unblockAccount(
      accountId,
      { reasonText: 'Review completed.' },
      'key-0002',
      actor,
    );

    expect(second).toEqual(first);
    expect(h.blocks.unblockCalls).toBe(1);
  });
});
