import { ConflictException, NotFoundException } from '@nestjs/common';
import type { AccountBlock } from '@prisma/client';
import {
  AccountBlockRepository,
  BlockAccountInput,
  BlockOutcome,
  UnblockAccountInput,
  UnblockOutcome,
} from '../../apps/s2-account-ledger/src/account-ledger/repositories/account-block.repository';
import { AccountBlockService } from '../../apps/s2-account-ledger/src/account-ledger/account-block-service.service';

class FakeBlockRepository extends AccountBlockRepository {
  blockOutcome: BlockOutcome = {
    kind: 'blocked',
    block: { blockId: 'b-1', active: true, blockedUntil: null } as AccountBlock,
  };
  unblockOutcome: UnblockOutcome = {
    kind: 'unblocked',
    block: { blockId: 'b-1', active: false, blockedUntil: null } as AccountBlock,
  };
  active: AccountBlock | null = null;
  readonly calls: Array<BlockAccountInput | UnblockAccountInput> = [];

  async save(block: AccountBlock): Promise<AccountBlock> {
    return block;
  }

  async findById(): Promise<AccountBlock | null> {
    return null;
  }

  async findMany(): Promise<AccountBlock[]> {
    return [];
  }

  async create(): Promise<AccountBlock> {
    throw new Error('not used');
  }

  async findActive(): Promise<AccountBlock | null> {
    return this.active;
  }

  async block(input: BlockAccountInput): Promise<BlockOutcome> {
    this.calls.push(input);
    return this.blockOutcome;
  }

  async unblock(input: UnblockAccountInput): Promise<UnblockOutcome> {
    this.calls.push(input);
    return this.unblockOutcome;
  }
}

const actor = { staffId: 's-1', label: 'support:mona' };

function build() {
  const repository = new FakeBlockRepository();
  return { repository, service: new AccountBlockService(repository) };
}

describe('S2-WALLET-06/07 - manual blocks are owned by S2', () => {
  it('creates a block for the support actor and returns the view', async () => {
    const { repository, service } = build();

    await expect(
      service.block(
        'c-1',
        {
          subjectType: 'CUSTOMER',
          reasonCode: 'FRAUD_REVIEW',
          reasonText: 'Customer reported unauthorized activity.',
        },
        actor,
      ),
    ).resolves.toEqual({ blockId: 'b-1', active: true, blockedUntil: null });
    expect(repository.calls[0]).toMatchObject({ subjectId: 'c-1', actor });
  });

  it('rejects a second active block with 409', async () => {
    const { repository, service } = build();
    repository.blockOutcome = { kind: 'already-blocked' };

    await expect(
      service.block(
        'c-1',
        { subjectType: 'CUSTOMER', reasonCode: 'FRAUD_REVIEW', reasonText: 'again' },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns 404 for an account that does not exist', async () => {
    const { repository, service } = build();
    repository.blockOutcome = { kind: 'not-found' };

    await expect(
      service.block(
        'c-x',
        { subjectType: 'CUSTOMER', reasonCode: 'FRAUD_REVIEW', reasonText: 'unknown' },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deactivates the active block and audits the unblock', async () => {
    const { repository, service } = build();

    await expect(service.unblock('c-1', 'CUSTOMER', 'Review completed.', actor)).resolves.toEqual({
      blockId: 'b-1',
      active: false,
      blockedUntil: null,
    });
    expect(repository.calls[0]).toMatchObject({
      subjectId: 'c-1',
      reasonText: 'Review completed.',
      actor,
    });
  });

  it('is idempotent when nothing is active', async () => {
    const { repository, service } = build();
    repository.unblockOutcome = {
      kind: 'not-blocked',
      last: { blockId: 'b-9', active: false, blockedUntil: null } as AccountBlock,
    };

    await expect(service.unblock('c-1', 'CUSTOMER', 'again', actor)).resolves.toEqual({
      blockId: 'b-9',
      active: false,
      blockedUntil: null,
    });
  });

  it('reports a payment as blocked only while an active block exists', async () => {
    const { repository, service } = build();

    await expect(service.isBlocked('CUSTOMER', 'c-1')).resolves.toBe(false);
    repository.active = { blockId: 'b-1' } as AccountBlock;
    await expect(service.isBlocked('CUSTOMER', 'c-1')).resolves.toBe(true);
  });
});
