import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { IdempotencyRecord } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { ActorType } from '../ports/actor-context.port';
import type { FraudTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './fraud-unit-of-work';

export const IDEMPOTENCY_ENDPOINT = 'POST /admin/limit-rules';

/** What the caller supplies to claim a key; ids and status come from the store. */
export interface IdempotencyClaimInput {
  actorType: ActorType;
  actorId: string;
  endpoint: string;
  idempotencyKey: string;
  payloadHash: string;
  startedAt: Date;
  retentionUntil: Date;
}

/** A claimed row plus the outcome of the claim. */
export interface IdempotencyRecordState extends IdempotencyClaimInput {
  idempotencyId: string;
  status: 'IN_FLIGHT' | 'COMPLETED';
  responseSnapshot: unknown;
  responseStatus: number | null;
  completedAt: Date | null;
}

export interface IdempotencyClaim {
  record: IdempotencyRecordState;
  claimed: boolean;
  payloadHashMatches: boolean;
}

const CLAIM_ATTEMPTS = 3;

// Duck-typed so a conflict from another generated Prisma client is still a
// conflict, not an opaque 500 from the global problem filter.
const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

const keyOf = (record: {
  actorType: ActorType;
  actorId: string;
  endpoint: string;
  idempotencyKey: string;
}) => ({
  actorType: record.actorType,
  actorId: record.actorId,
  endpoint: record.endpoint,
  idempotencyKey: record.idempotencyKey,
});

const stateOf = (record: IdempotencyRecord): IdempotencyRecordState => ({
  idempotencyId: record.idempotencyId,
  actorType: record.actorType,
  actorId: record.actorId,
  endpoint: record.endpoint,
  idempotencyKey: record.idempotencyKey,
  payloadHash: record.payloadHash,
  responseSnapshot: record.responseSnapshot,
  responseStatus: record.responseStatus,
  status: record.status,
  startedAt: record.startedAt,
  completedAt: record.completedAt,
  retentionUntil: record.retentionUntil,
});

/**
 * Claims `(actorType, actorId, endpoint, key)` by unique insert before work and
 * completes it in the same transaction as the effect. A key reused with a
 * different payload hash is reported, never stored as a conflict row.
 */
export abstract class IdempotencyRecordRepository {
  abstract claim(input: IdempotencyClaimInput): Promise<IdempotencyClaim>;
  abstract complete(record: IdempotencyRecordState, transaction?: FraudTransaction): Promise<void>;
  abstract find(
    actorType: ActorType,
    actorId: string,
    endpoint: string,
    key: string,
  ): Promise<IdempotencyRecordState | null>;
}

@Injectable()
export class PrismaIdempotencyRecordRepository extends IdempotencyRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async claim(input: IdempotencyClaimInput): Promise<IdempotencyClaim> {
    for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt += 1) {
      try {
        const created = await this.prisma.idempotencyRecord.create({
          data: { ...input, status: 'IN_FLIGHT' },
        });
        return { record: stateOf(created), claimed: true, payloadHashMatches: true };
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error;
        }
        const existing = await this.prisma.idempotencyRecord.findUnique({
          where: { actorType_actorId_endpoint_idempotencyKey: keyOf(input) },
        });
        if (existing) {
          return {
            record: stateOf(existing),
            claimed: false,
            payloadHashMatches: existing.payloadHash === input.payloadHash,
          };
        }
        // The conflicting row vanished before it was readable; try to claim
        // again rather than turning a transient race into an opaque 500.
      }
    }

    throw new ConflictException({
      message: 'Idempotency claim could not be resolved.',
      code: 'STATE_CONFLICT',
    });
  }

  async complete(record: IdempotencyRecordState, transaction?: FraudTransaction): Promise<void> {
    await clientFor(this.prisma, transaction).idempotencyRecord.update({
      where: { actorType_actorId_endpoint_idempotencyKey: keyOf(record) },
      data: {
        status: 'COMPLETED',
        responseStatus: record.responseStatus,
        responseSnapshot:
          record.responseSnapshot === null || record.responseSnapshot === undefined
            ? Prisma.JsonNull
            : (record.responseSnapshot as Prisma.InputJsonValue),
        completedAt: record.completedAt ?? new Date(),
      },
    });
  }

  async find(
    actorType: ActorType,
    actorId: string,
    endpoint: string,
    key: string,
  ): Promise<IdempotencyRecordState | null> {
    const record = await this.prisma.idempotencyRecord.findUnique({
      where: {
        actorType_actorId_endpoint_idempotencyKey: {
          actorType,
          actorId,
          endpoint,
          idempotencyKey: key,
        },
      },
    });

    return record ? stateOf(record) : null;
  }
}
