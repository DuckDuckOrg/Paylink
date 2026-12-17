import { Injectable } from '@nestjs/common';
import type { IdempotencyRecord, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  ClaimIdempotencyInput,
  IdempotencyClaim,
  IdempotencyKey,
  IdempotencyRecordRepository,
} from '../ports/idempotency-record.repository';

const whereOf = (key: IdempotencyKey) => ({
  actorType_actorId_endpoint_idempotencyKey: {
    actorType: key.actorType,
    actorId: key.actorId,
    endpoint: key.endpoint,
    idempotencyKey: key.key,
  },
});

@Injectable()
export class PrismaIdempotencyRecordRepository extends IdempotencyRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  private client(tx?: Prisma.TransactionClient): Prisma.TransactionClient {
    return (tx ?? this.prisma) as Prisma.TransactionClient;
  }

  async claim(
    input: ClaimIdempotencyInput,
    tx?: Prisma.TransactionClient,
  ): Promise<IdempotencyClaim> {
    const client = this.client(tx);
    // ON CONFLICT DO NOTHING, never a thrown unique violation: a caught error
    // would leave an enclosing Postgres transaction aborted.
    const inserted = await client.idempotencyRecord.createMany({
      data: [
        {
          idempotencyId: input.idempotencyId,
          actorType: input.actorType,
          actorId: input.actorId,
          endpoint: input.endpoint,
          idempotencyKey: input.key,
          payloadHash: input.payloadHash,
          status: 'IN_FLIGHT',
          startedAt: input.startedAt,
          retentionUntil: input.retentionUntil,
        },
      ],
      skipDuplicates: true,
    });

    const existing = await client.idempotencyRecord.findUnique({ where: whereOf(input) });
    if (!existing) throw new Error('Idempotency claim returned no row');
    return {
      record: existing,
      claimed: inserted.count === 1,
      payloadHashMatches: existing.payloadHash === input.payloadHash,
    };
  }

  async lock(key: IdempotencyKey, tx: Prisma.TransactionClient): Promise<IdempotencyRecord | null> {
    const rows = await tx.$queryRaw<Array<{ idempotency_id: string }>>`
      SELECT "idempotency_id" FROM "s2_account"."idempotency_record"
      WHERE "actor_type" = ${key.actorType}::"s2_account"."ActorType"
        AND "actor_id" = ${key.actorId}::uuid
        AND "endpoint" = ${key.endpoint}
        AND "idempotency_key" = ${key.key}
      FOR UPDATE
    `;
    if (!rows[0]) return null;
    return tx.idempotencyRecord.findUnique({ where: whereOf(key) });
  }

  find(key: IdempotencyKey, tx?: Prisma.TransactionClient): Promise<IdempotencyRecord | null> {
    return this.client(tx).idempotencyRecord.findUnique({ where: whereOf(key) });
  }

  async complete(
    key: IdempotencyKey,
    responseStatus: number,
    responseSnapshot: Prisma.InputJsonValue,
    tx: Prisma.TransactionClient,
  ): Promise<IdempotencyRecord> {
    // Only an IN_FLIGHT row is completed; a stored result is never overwritten.
    // updateMany does not accept the composite unique input, so spell it out.
    const updated = await tx.idempotencyRecord.updateMany({
      where: {
        actorType: key.actorType,
        actorId: key.actorId,
        endpoint: key.endpoint,
        idempotencyKey: key.key,
        status: 'IN_FLIGHT',
      },
      data: {
        status: 'COMPLETED',
        responseStatus,
        responseSnapshot,
        completedAt: new Date(),
      },
    });
    const record = await tx.idempotencyRecord.findUnique({ where: whereOf(key) });
    if (!record) throw new Error('Idempotency record disappeared while completing it');
    if (updated.count === 0 && record.status !== 'COMPLETED') {
      throw new Error('Idempotency record could not be completed');
    }
    return record;
  }
}
