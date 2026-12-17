import { jest } from '@jest/globals';
import type { PrismaService } from '../../apps/s4-fraud-risk/src/database/prisma.service';
import type { IdempotencyClaimInput } from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/idempotency-record.repository';
import { PrismaIdempotencyRecordRepository } from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/idempotency-record.repository';

const input: IdempotencyClaimInput = {
  actorType: 'STAFF',
  actorId: '00000000-0000-4000-8000-0000000000c1',
  endpoint: 'POST /admin/limit-rules',
  idempotencyKey: 'idem-key-0001',
  payloadHash: 'a'.repeat(64),
  startedAt: new Date('2026-12-17T00:00:00.000Z'),
  retentionUntil: new Date('2027-03-17T00:00:00.000Z'),
};

const created = {
  ...input,
  idempotencyId: '00000000-0000-4000-8000-0000000000bb',
  status: 'IN_FLIGHT' as const,
  responseSnapshot: null,
  responseStatus: null,
  completedAt: null,
};

const repositoryWith = (
  create: jest.Mock,
  findUnique: jest.Mock,
): PrismaIdempotencyRecordRepository =>
  new PrismaIdempotencyRecordRepository({
    idempotencyRecord: { create, findUnique },
  } as unknown as PrismaService);

describe('S4-FRAUD-02 - idempotency claim race', () => {
  it('S4-FRAUD-02 - retries when a conflicting row has vanished', async () => {
    const create = jest
      .fn<() => Promise<typeof created>>()
      .mockRejectedValueOnce({ code: 'P2002' })
      .mockResolvedValueOnce(created);
    const findUnique = jest.fn<() => Promise<null>>().mockResolvedValue(null);

    await expect(repositoryWith(create, findUnique).claim(input)).resolves.toMatchObject({
      claimed: true,
      record: { idempotencyId: created.idempotencyId },
    });
    expect(create).toHaveBeenCalledTimes(2);
    expect(findUnique).toHaveBeenCalledTimes(1);
  });

  it('S4-FRAUD-02 - bounded retries end as a documented conflict', async () => {
    const create = jest.fn<() => Promise<never>>().mockRejectedValue({ code: 'P2002' });
    const findUnique = jest.fn<() => Promise<null>>().mockResolvedValue(null);

    await expect(repositoryWith(create, findUnique).claim(input)).rejects.toMatchObject({
      status: 409,
      response: { code: 'STATE_CONFLICT' },
    });
    expect(create).toHaveBeenCalledTimes(3);
  });
});
