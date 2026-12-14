import type { IdempotencyRecord } from '../entities/idempotency-record.entity';

/**
 * Result of claiming an idempotency key. `claimed` is false when the key was
 * already used; `payloadHashMatches` is false when the same key carried a
 * different payload, which the caller turns into a 409.
 */
export interface IdempotencyClaim {
  record: IdempotencyRecord;
  claimed: boolean;
  payloadHashMatches: boolean;
}
