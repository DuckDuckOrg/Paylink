import { BadRequestException } from '@nestjs/common';

/** Cursors are scoped to one endpoint so they cannot be replayed elsewhere. */
export type CursorScope = 'payments.search' | 'fee-rules.list' | 'promotions.list';

/** Opaque cursor over one keyset position. `rank` is the optional second sort key. */
export interface KeysetPosition {
  at: Date;
  id: string;
  /** Optional second sort value (fee-rule version); omitted by the other scopes. */
  rank?: number;
}

interface CursorPayload {
  s: CursorScope;
  t: string;
  id: string;
  r?: number;
  iat: string;
}

/** Cursors expire after 24 hours (the S3 SPEC owns the rule; S7 uses the same). */
export const CURSOR_TTL_MS = 24 * 60 * 60 * 1000;
export const CURSOR_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_ID_LENGTH = 64;

/**
 * The cursor carries only a position inside an already-scoped query, so it is
 * opaque but unsigned: tampering can at most move the reader within the rows
 * its own scope already allows.
 */
export function encodeCursor(
  scope: CursorScope,
  position: KeysetPosition,
  issuedAt = new Date(),
): string {
  const payload: CursorPayload = {
    s: scope,
    t: position.at.toISOString(),
    id: position.id,
    iat: issuedAt.toISOString(),
  };
  if (position.rank !== undefined) {
    payload.r = position.rank;
  }
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(scope: CursorScope, value: string, now = new Date()): KeysetPosition {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as Partial<CursorPayload> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.s !== scope ||
      typeof parsed.t !== 'string' ||
      typeof parsed.id !== 'string' ||
      parsed.id.length === 0 ||
      parsed.id.length > MAX_ID_LENGTH ||
      typeof parsed.iat !== 'string' ||
      (parsed.r !== undefined && (!Number.isInteger(parsed.r) || parsed.r < 0))
    ) {
      throw new Error('invalid cursor payload');
    }
    const at = new Date(parsed.t);
    const issuedAt = new Date(parsed.iat);
    if (Number.isNaN(at.getTime()) || Number.isNaN(issuedAt.getTime())) {
      throw new Error('invalid cursor payload');
    }
    if (issuedAt.getTime() - now.getTime() > CURSOR_CLOCK_SKEW_MS) {
      throw new Error('invalid cursor payload');
    }
    if (now.getTime() - issuedAt.getTime() > CURSOR_TTL_MS) {
      throw new BadRequestException('cursor has expired');
    }
    return {
      at,
      id: parsed.id,
      ...(parsed.r !== undefined ? { rank: parsed.r } : {}),
    };
  } catch (error) {
    if (error instanceof BadRequestException) {
      throw error;
    }
    throw new BadRequestException('cursor is invalid');
  }
}
