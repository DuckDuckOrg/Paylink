import type { VelocityBlock } from '@prisma/client';
import { VelocityCounter } from '../../apps/s4-fraud-risk/src/fraud-checks/ports/velocity-counter.port';
import {
  VelocityBlockInput,
  VelocityBlockRepository,
} from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/velocity-block.repository';
import {
  VELOCITY_ATTEMPT_LIMIT,
  VelocityFilter,
} from '../../apps/s4-fraud-risk/src/fraud-checks/velocity-filter.service';

class FakeCounter extends VelocityCounter {
  count = 0;
  seen = new Set<string>();
  readonly hits: string[] = [];

  async hit(_subjectKey: string, attemptId: string): Promise<number> {
    this.hits.push(attemptId);
    if (this.seen.has(attemptId)) {
      return 0; // idempotent retry: not counted again
    }
    this.seen.add(attemptId);
    this.count += 1;
    return this.count;
  }
}

class FakeVelocityBlocks extends VelocityBlockRepository {
  active: VelocityBlock | null = null;
  readonly created: VelocityBlockInput[] = [];

  async findActive(): Promise<VelocityBlock | null> {
    return this.active;
  }

  async createWithAudit(input: VelocityBlockInput): Promise<VelocityBlock> {
    this.created.push(input);
    return { blockId: 'vb-1', ...input } as unknown as VelocityBlock;
  }
}

const context = { subjectType: 'CUSTOMER', subjectId: 'c-1' };

function build() {
  const counter = new FakeCounter();
  const blocks = new FakeVelocityBlocks();
  return { counter, blocks, filter: new VelocityFilter(counter, blocks) };
}

describe('S4 velocity filter - 6 attempts in 60s blocks for 10 minutes', () => {
  it('allows attempts below the limit', async () => {
    const { filter } = build();

    for (let i = 0; i < VELOCITY_ATTEMPT_LIMIT - 1; i += 1) {
      await expect(filter.check({ ...context, attemptId: `a-${i}` })).resolves.toEqual({
        allowed: true,
      });
    }
  });

  it('blocks the 6th attempt and persists the durable S4 block', async () => {
    const { blocks, filter } = build();
    for (let i = 0; i < VELOCITY_ATTEMPT_LIMIT - 1; i += 1) {
      await filter.check({ ...context, attemptId: `a-${i}` });
    }

    await expect(filter.check({ ...context, attemptId: 'a-6' })).resolves.toEqual({
      allowed: false,
    });
    expect(blocks.created).toHaveLength(1);
    expect(blocks.created[0]).toMatchObject({
      subjectType: 'CUSTOMER',
      subjectId: 'c-1',
      reason: 'VELOCITY',
      attemptCount: VELOCITY_ATTEMPT_LIMIT,
    });
  });

  it('does not count an idempotent retry of the same attempt', async () => {
    const { counter, filter } = build();
    await filter.check({ ...context, attemptId: 'same' });

    await expect(filter.check({ ...context, attemptId: 'same' })).resolves.toEqual({
      allowed: true,
    });
    expect(counter.count).toBe(1);
  });

  it('short-circuits on an active block without touching the counter', async () => {
    const { counter, blocks, filter } = build();
    blocks.active = { blockId: 'vb-1' } as VelocityBlock;

    await expect(filter.check({ ...context, attemptId: 'a-1' })).resolves.toEqual({
      allowed: false,
    });
    expect(counter.hits).toHaveLength(0);
  });
});
