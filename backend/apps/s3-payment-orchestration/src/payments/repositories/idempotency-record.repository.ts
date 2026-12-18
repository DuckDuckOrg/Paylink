import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ActorType, IdempotencyRecord } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { IdempotencyClaim } from '../domain/idempotency-claim';
import type { IdempotencyResponse } from '../domain/idempotency-response';
import type { PaymentTransaction } from '../unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

type IdempotencyKey = Pick<
  IdempotencyRecord,
  'actorType' | 'actorId' | 'endpoint' | 'idempotencyKey'
>;

const keyOf = (record: IdempotencyKey) => ({
  actorType: record.actorType,
  actorId: record.actorId,
  endpoint: record.endpoint,
  idempotencyKey: record.idempotencyKey,
});

/**
 * Claims `(actorType, actorId, endpoint, key)` by unique insert before work and
 * completes it in the same transaction as the effect. A repeated key with a
 * different payload hash is reported, never stored as a CONFLICT row.
 */
export abstract class IdempotencyRecordRepository {
  abstract claim(record: Prisma.IdempotencyRecordUncheckedCreateInput): Promise<IdempotencyClaim>;
  abstract find(
    actorType: ActorType,
    actorId: string,
    endpoint: string,
    key: string,
  ): Promise<IdempotencyRecord | null>;
  abstract complete(
    record: IdempotencyRecord,
    response: IdempotencyResponse,
    transaction?: PaymentTransaction,
  ): Promise<void>;
  abstract attachPayment(
    record: IdempotencyRecord,
    paymentRef: string,
    transaction?: PaymentTransaction,
  ): Promise<void>;
  abstract findById(id: string): Promise<IdempotencyRecord | null>;
  abstract findMany(args?: Prisma.IdempotencyRecordFindManyArgs): Promise<IdempotencyRecord[]>;
  abstract create(data: Prisma.IdempotencyRecordCreateInput): Promise<IdempotencyRecord>;
}

@Injectable()
export class PrismaIdempotencyRecordRepository extends IdempotencyRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async claim(record: Prisma.IdempotencyRecordUncheckedCreateInput): Promise<IdempotencyClaim> {
    try {
      const created = await this.prisma.idempotencyRecord.create({ data: record });
      return { record: created, claimed: true, payloadHashMatches: true };
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      const existing = await this.prisma.idempotencyRecord.findUnique({
        where: { actorType_actorId_endpoint_idempotencyKey: keyOf(record) },
      });
      if (!existing) {
        // The row that caused the conflict vanished; let the caller retry.
        throw error;
      }
      return {
        record: existing,
        claimed: false,
        payloadHashMatches: existing.payloadHash === record.payloadHash,
      };
    }
  }

  find(
    actorType: ActorType,
    actorId: string,
    endpoint: string,
    key: string,
  ): Promise<IdempotencyRecord | null> {
    return this.prisma.idempotencyRecord.findUnique({
      where: {
        actorType_actorId_endpoint_idempotencyKey: {
          actorType,
          actorId,
          endpoint,
          idempotencyKey: key,
        },
      },
    });
  }

  async complete(
    record: IdempotencyRecord,
    response: IdempotencyResponse,
    transaction?: PaymentTransaction,
  ): Promise<void> {
    await clientFor(this.prisma, transaction).idempotencyRecord.updateMany({
      // The first completed response wins: a loser must never overwrite it.
      where: { ...keyOf(record), status: 'IN_FLIGHT' },
      data: {
        status: 'COMPLETED',
        responseStatus: response.status,
        responseSnapshot: response.body as Prisma.InputJsonValue,
        completedAt: new Date(),
        ...(response.paymentRef ? { paymentRef: response.paymentRef } : {}),
      },
    });
  }

  async attachPayment(
    record: IdempotencyRecord,
    paymentRef: string,
    transaction?: PaymentTransaction,
  ): Promise<void> {
    await clientFor(this.prisma, transaction).idempotencyRecord.updateMany({
      where: { ...keyOf(record), status: 'IN_FLIGHT' },
      data: { paymentRef },
    });
  }

  findById(id: string): Promise<IdempotencyRecord | null> {
    return this.prisma.idempotencyRecord.findUnique({ where: { idempotencyId: id } });
  }
  findMany(args?: Prisma.IdempotencyRecordFindManyArgs): Promise<IdempotencyRecord[]> {
    return this.prisma.idempotencyRecord.findMany(args);
  }

  create(data: Prisma.IdempotencyRecordCreateInput): Promise<IdempotencyRecord> {
    return this.prisma.idempotencyRecord.create({ data });
  }
}
