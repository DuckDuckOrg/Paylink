import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ActorType, IdempotencyRecord } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { FeesTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './fees-unit-of-work';

export const FEE_RULE_CREATE_ENDPOINT = 'POST /admin/fee-rules';
export const PROMOTION_CREATE_ENDPOINT = 'POST /admin/promotions';

export interface IdempotencyClaimInput {
  actorType: ActorType;
  actorId: string;
  endpoint: string;
  idempotencyKey: string;
  payloadHash: string;
  startedAt: Date;
  retentionUntil: Date;
}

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

/** Claims before the write and completes in the same transaction as the effect. */
export abstract class FeeIdempotencyRepository {
  abstract claim(input: IdempotencyClaimInput): Promise<IdempotencyClaim>;
  abstract complete(record: IdempotencyRecordState, transaction?: FeesTransaction): Promise<void>;
}

@Injectable()
export class PrismaFeeIdempotencyRepository extends FeeIdempotencyRepository {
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
      }
    }
    throw new ConflictException({
      message: 'Idempotency claim could not be resolved.',
      code: 'STATE_CONFLICT',
    });
  }

  async complete(record: IdempotencyRecordState, transaction?: FeesTransaction): Promise<void> {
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
}
