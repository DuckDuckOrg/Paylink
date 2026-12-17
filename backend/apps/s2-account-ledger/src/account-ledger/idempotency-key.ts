import { BadRequestException } from '@nestjs/common';

export const IDEMPOTENCY_KEY_MIN = 8;
export const IDEMPOTENCY_KEY_MAX = 120;

/** The column is VarChar(120); reject overlong keys before Prisma does. */
export function requireIdempotencyKey(value: string | undefined): string {
  if (!value || value.length < IDEMPOTENCY_KEY_MIN || value.length > IDEMPOTENCY_KEY_MAX) {
    throw new BadRequestException(
      `Idempotency-Key must be ${IDEMPOTENCY_KEY_MIN} to ${IDEMPOTENCY_KEY_MAX} characters`,
    );
  }
  return value;
}
