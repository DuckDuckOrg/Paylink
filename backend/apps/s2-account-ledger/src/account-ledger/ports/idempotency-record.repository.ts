import type { ActorType, IdempotencyRecord, Prisma } from '@prisma/client';

export interface IdempotencyKey {
  actorType: ActorType;
  actorId: string;
  endpoint: string;
  key: string;
}

export interface ClaimIdempotencyInput extends IdempotencyKey {
  idempotencyId: string;
  payloadHash: string;
  startedAt: Date;
  retentionUntil: Date;
}

export interface IdempotencyClaim {
  record: IdempotencyRecord;
  claimed: boolean;
  payloadHashMatches: boolean;
}

/**
 * Claims `(actorType, actorId, endpoint, key)` by unique insert. A completed
 * record is never overwritten; a different payload hash is reported as a
 * mismatch and stores no conflict row.
 */
export abstract class IdempotencyRecordRepository {
  abstract claim(
    input: ClaimIdempotencyInput,
    tx?: Prisma.TransactionClient,
  ): Promise<IdempotencyClaim>;
  abstract lock(
    key: IdempotencyKey,
    tx: Prisma.TransactionClient,
  ): Promise<IdempotencyRecord | null>;
  abstract find(
    key: IdempotencyKey,
    tx?: Prisma.TransactionClient,
  ): Promise<IdempotencyRecord | null>;
  abstract complete(
    key: IdempotencyKey,
    responseStatus: number,
    responseSnapshot: Prisma.InputJsonValue,
    tx: Prisma.TransactionClient,
  ): Promise<IdempotencyRecord>;
}
