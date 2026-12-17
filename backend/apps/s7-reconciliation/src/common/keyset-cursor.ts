import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';

/** Cursors are scoped to one endpoint so they cannot be replayed elsewhere. */
export type CursorScope = 'reconciliation.reports' | 'reconciliation.discrepancies';

/** Opaque cursor over a `(timestamp, id)` sort key. */
export interface KeysetCursor {
  at: Date;
  id: string;
}

interface CursorPayload {
  s: CursorScope;
  t: string;
  id: string;
  iat: string;
}

const TTL_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export function encodeCursor(
  scope: CursorScope,
  cursor: KeysetCursor,
  issuedAt = new Date(),
): string {
  const payload: CursorPayload = {
    s: scope,
    t: cursor.at.toISOString(),
    id: cursor.id,
    iat: issuedAt.toISOString(),
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(scope: CursorScope, value: string, now = new Date()): KeysetCursor {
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
      !isUUID(parsed.id) ||
      typeof parsed.iat !== 'string'
    ) {
      throw new Error('invalid cursor payload');
    }
    const at = new Date(parsed.t);
    const issuedAt = new Date(parsed.iat);
    if (Number.isNaN(at.getTime()) || Number.isNaN(issuedAt.getTime())) {
      throw new Error('invalid cursor payload');
    }
    if (issuedAt.getTime() - now.getTime() > CLOCK_SKEW_MS) {
      throw new Error('invalid cursor payload');
    }
    if (now.getTime() - issuedAt.getTime() > TTL_MS) {
      throw new BadRequestException('cursor has expired');
    }
    return { at, id: parsed.id };
  } catch (error) {
    if (error instanceof BadRequestException) {
      throw error;
    }
    throw new BadRequestException('cursor is invalid');
  }
}
