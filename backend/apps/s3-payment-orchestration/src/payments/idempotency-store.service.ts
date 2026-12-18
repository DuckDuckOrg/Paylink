import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import type { ActorType, IdempotencyRecord } from '@prisma/client';
import { IdempotencyRecordRepository } from './repositories/idempotency-record.repository';

export const PAY_BILL_ENDPOINT = 'POST /payments';
const IDEMPOTENCY_RETENTION_DAYS = 90;

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  }
  return value;
};

export function requirePaymentIdempotencyKey(raw: string | undefined): string {
  const key = raw?.trim();
  if (!key || key.length < 8 || key.length > 128 || /[^\x21-\x7e]/.test(key)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Idempotency-Key header is required and must be 8-128 visible ASCII characters.',
    });
  }
  return key;
}

export function hashPayRequestPayload(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(payload)), 'utf8')
    .digest('hex');
}

export function replayOrThrow(record: IdempotencyRecord): unknown | null {
  if (record.status !== 'COMPLETED') {
    return null;
  }
  if (record.responseStatus && record.responseStatus >= 400) {
    throw new HttpException(
      (record.responseSnapshot as Record<string, unknown>) ?? { message: 'Request failed' },
      record.responseStatus,
    );
  }
  return record.responseSnapshot ?? null;
}

@Injectable()
export class IdempotencyStore {
  constructor(private readonly records: IdempotencyRecordRepository) {}

  async claim(
    actorType: ActorType,
    actorId: string,
    endpoint: string,
    key: string,
    payload: unknown,
    now = new Date(),
  ): Promise<{ record: IdempotencyRecord; replayed: unknown | null }> {
    const retentionUntil = new Date(now.getTime() + IDEMPOTENCY_RETENTION_DAYS * 86_400_000);
    const result = await this.records.claim({
      idempotencyId: randomUUID(),
      actorType,
      actorId,
      endpoint,
      idempotencyKey: key,
      payloadHash: hashPayRequestPayload(payload),
      responseSnapshot: null,
      responseStatus: null,
      status: 'IN_FLIGHT',
      paymentRef: null,
      startedAt: now,
      completedAt: null,
      retentionUntil,
    });

    if (!result.claimed) {
      if (!result.payloadHashMatches) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'Idempotency-Key reused with a different payload.',
        });
      }
      if (result.record.status === 'COMPLETED') {
        return { record: result.record, replayed: replayOrThrow(result.record) };
      }
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'An identical payment request is still in flight.',
      });
    }

    return { record: result.record, replayed: null };
  }
}
