import { BadRequestException } from '@nestjs/common';

/** Cursors are opaque and expire after 24 hours (api-endpoints.md §4). */
export const CURSOR_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 60 * 1000;

export interface FeeRuleCursorPosition {
  effectiveFrom: Date;
  version: number;
  feeRuleId: string;
}

export interface PromotionCursorPosition {
  startsAt: Date;
  promotionId: string;
}

interface CursorPayload {
  v: 1;
  e: string;
  i: string;
  n?: number;
  t: number;
}

const invalid = (): BadRequestException =>
  new BadRequestException('Cursor is malformed or expired.');

function encode(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decode(value: string, now: Date): CursorPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (!parsed || typeof parsed !== 'object') {
    throw invalid();
  }
  const payload = parsed as Partial<CursorPayload>;
  if (
    payload.v !== 1 ||
    typeof payload.e !== 'string' ||
    typeof payload.i !== 'string' ||
    typeof payload.t !== 'number' ||
    (payload.n !== undefined && !Number.isInteger(payload.n))
  ) {
    throw invalid();
  }
  if (payload.t > now.getTime() + MAX_CLOCK_SKEW_MS || now.getTime() - payload.t > CURSOR_TTL_MS) {
    throw invalid();
  }
  return payload as CursorPayload;
}

export function encodeFeeRuleCursor(
  position: FeeRuleCursorPosition,
  issuedAt = new Date(),
): string {
  return encode({
    v: 1,
    e: position.effectiveFrom.toISOString(),
    n: position.version,
    i: position.feeRuleId,
    t: issuedAt.getTime(),
  });
}

export function decodeFeeRuleCursor(value: string, now = new Date()): FeeRuleCursorPosition {
  const payload = decode(value, now);
  const effectiveFrom = new Date(payload.e);
  if (
    Number.isNaN(effectiveFrom.getTime()) ||
    !payload.n ||
    payload.n < 1 ||
    payload.i.length === 0
  ) {
    throw invalid();
  }
  return { effectiveFrom, version: payload.n, feeRuleId: payload.i };
}

export function encodePromotionCursor(
  position: PromotionCursorPosition,
  issuedAt = new Date(),
): string {
  return encode({
    v: 1,
    e: position.startsAt.toISOString(),
    i: position.promotionId,
    t: issuedAt.getTime(),
  });
}

export function decodePromotionCursor(value: string, now = new Date()): PromotionCursorPosition {
  const payload = decode(value, now);
  const startsAt = new Date(payload.e);
  if (Number.isNaN(startsAt.getTime()) || payload.i.length === 0) {
    throw invalid();
  }
  return { startsAt, promotionId: payload.i };
}
