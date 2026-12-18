import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { ActorType, IdempotencyRecord } from '@prisma/client';
import type { IdempotencyResponse } from './domain/idempotency-response';
import { IdempotencyRecordRepository } from './repositories/idempotency-record.repository';
import type { PaymentTransaction } from './unit-of-work.port';

const VISIBLE_ASCII = /^[\x21-\x7e]{8,128}$/;

export interface IdempotencyClaimInput {
  actorType: ActorType;
  actorId: string;
  endpoint: string;
  key: string;
  hash: string;
  now: Date;
  retentionUntil: Date;
}

export type IdempotencyDecision =
  | { kind: 'PROCEED'; record: IdempotencyRecord; claimed: boolean }
  | { kind: 'REPLAY'; record: IdempotencyRecord };

/** OpenAPI `IdempotencyKey`: 8-128 visible ASCII characters. */
export function requireIdempotencyKey(key: string | undefined): string {
  if (!key || !VISIBLE_ASCII.test(key)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Idempotency-Key must be 8-128 visible ASCII characters.',
    });
  }
  return key;
}

/**
 * Application rule around the durable unique claim: the key is scoped to the
 * actor and endpoint, bound to the payload hash, replayed when complete and
 * rejected when the same key carries a different payload. A conflict is never
 * stored as a row.
 */
@Injectable()
export class IdempotencyStore {
  constructor(private readonly records: IdempotencyRecordRepository) {}

  async claim(input: IdempotencyClaimInput): Promise<IdempotencyDecision> {
    const claim = await this.records.claim({
      actorType: input.actorType,
      actorId: input.actorId,
      endpoint: input.endpoint,
      idempotencyKey: input.key,
      payloadHash: input.hash,
      status: 'IN_FLIGHT',
      startedAt: input.now,
      retentionUntil: input.retentionUntil,
    });

    if (!claim.claimed) {
      if (!claim.payloadHashMatches) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'This Idempotency-Key was already used with a different payload.',
        });
      }
      if (claim.record.status === 'COMPLETED') {
        return { kind: 'REPLAY', record: claim.record };
      }
    }

    // `claimed` is false for an in-flight duplicate: the caller decides whether
    // to join the work or reject it, while payBill keeps its resume behaviour.
    return { kind: 'PROCEED', record: claim.record, claimed: claim.claimed };
  }

  get(
    actorType: ActorType,
    actorId: string,
    endpoint: string,
    key: string,
  ): Promise<IdempotencyRecord | null> {
    return this.records.find(actorType, actorId, endpoint, key);
  }

  findById(idempotencyId: string): Promise<IdempotencyRecord | null> {
    return this.records.findById(idempotencyId);
  }

  complete(
    record: IdempotencyRecord,
    response: IdempotencyResponse,
    transaction?: PaymentTransaction,
  ): Promise<void> {
    return this.records.complete(record, response, transaction);
  }

  attachPayment(
    record: IdempotencyRecord,
    paymentRef: string,
    transaction?: PaymentTransaction,
  ): Promise<void> {
    return this.records.attachPayment(record, paymentRef, transaction);
  }
}
