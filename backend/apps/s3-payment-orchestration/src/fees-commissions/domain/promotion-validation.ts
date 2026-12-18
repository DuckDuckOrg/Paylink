import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Promotion } from '@prisma/client';
import type {
  CreatePromotionRequestDto,
  UpdatePromotionRequestDto,
} from '../dto/fees-commissions.dto';

const invalidWindow = (): BadRequestException =>
  new BadRequestException({
    code: 'VALIDATION_ERROR',
    message: 'endsAt must be after startsAt.',
  });

export function validatePromotionWindow(startsAt: Date, endsAt: Date): void {
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw invalidWindow();
  }
}

/**
 * Only supplied fields change. A null date means "keep the stored value":
 * both columns are NOT NULL and the documented example sends null to disable
 * the promotion without touching its window.
 */
export function mergePromotion(
  stored: Promotion,
  request: UpdatePromotionRequestDto,
): {
  status?: Promotion['status'];
  startsAt: Date;
  endsAt: Date;
  feeOverrideEgp?: string | null;
} {
  const startsAt = request.startsAt ? new Date(request.startsAt) : stored.startsAt;
  const endsAt = request.endsAt ? new Date(request.endsAt) : stored.endsAt;
  validatePromotionWindow(startsAt, endsAt);

  return {
    ...(request.status ? { status: request.status } : {}),
    startsAt,
    endsAt,
    ...(request.feeOverrideEgp !== undefined ? { feeOverrideEgp: request.feeOverrideEgp } : {}),
  };
}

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

/** SHA-256 over a canonical JSON body; binds an idempotency key to its payload. */
export function hashPromotionPayload(request: CreatePromotionRequestDto): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(request)))
    .digest('hex');
}
