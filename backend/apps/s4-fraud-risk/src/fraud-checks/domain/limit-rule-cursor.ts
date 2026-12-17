import { BadRequestException } from '@nestjs/common';

/** The sort key of the last row on a page plus the time the cursor was issued. */
export interface LimitRuleCursorPosition {
  effectiveFrom: Date;
  version: number;
  limitRuleId: string;
}

interface CursorPayload {
  v: 1;
  f: string;
  n: number;
  i: string;
  t: number;
}

/** Cursors are opaque and expire after 24 hours (docs/api/api-endpoints.md §4). */
export const LIMIT_RULE_CURSOR_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 60 * 1000;

const invalidCursor = (): BadRequestException =>
  new BadRequestException('Cursor is malformed or expired.');

export function encodeLimitRuleCursor(
  position: LimitRuleCursorPosition,
  issuedAt: Date = new Date(),
): string {
  const payload: CursorPayload = {
    v: 1,
    f: position.effectiveFrom.toISOString(),
    n: position.version,
    i: position.limitRuleId,
    t: issuedAt.getTime(),
  };

  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeLimitRuleCursor(
  cursor: string,
  now: Date = new Date(),
): LimitRuleCursorPosition {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }

  if (!parsed || typeof parsed !== 'object') {
    throw invalidCursor();
  }
  const value = parsed as Partial<CursorPayload>;
  if (
    value.v !== 1 ||
    typeof value.f !== 'string' ||
    !Number.isInteger(value.n) ||
    typeof value.i !== 'string' ||
    typeof value.t !== 'number'
  ) {
    throw invalidCursor();
  }

  const effectiveFrom = new Date(value.f);
  if (Number.isNaN(effectiveFrom.getTime()) || (value.n as number) < 1 || value.i.length === 0) {
    throw invalidCursor();
  }
  if (
    value.t > now.getTime() + MAX_CLOCK_SKEW_MS ||
    now.getTime() - value.t > LIMIT_RULE_CURSOR_TTL_MS
  ) {
    throw invalidCursor();
  }

  return { effectiveFrom, version: value.n as number, limitRuleId: value.i };
}
