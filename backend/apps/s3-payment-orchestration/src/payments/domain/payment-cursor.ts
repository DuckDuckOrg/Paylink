import { BadRequestException } from '@nestjs/common';

/** Cursors are scoped to one endpoint so they cannot be replayed elsewhere. */
export type PaymentCursorScope = 'payments.search';

/** Opaque cursor over the `(createdAt, paymentRef)` keyset position. */
export interface PaymentCursorPosition {
  createdAt: Date;
  paymentRef: string;
}

interface PaymentCursorPayload {
  s: PaymentCursorScope;
  t: string;
  id: string;
  iat: string;
}

export const PAYMENT_CURSOR_SCOPE: PaymentCursorScope = 'payments.search';
export const PAYMENT_CURSOR_TTL_MS = 24 * 60 * 60 * 1000;
export const PAYMENT_CURSOR_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_PAYMENT_REF_LENGTH = 40;

/**
 * The cursor carries only a position inside an already actor-scoped query, so
 * it is opaque but unsigned: tampering can at most move the reader within the
 * rows its own scope already allows.
 */
export function encodePaymentCursor(
  position: PaymentCursorPosition,
  issuedAt = new Date(),
): string {
  const payload: PaymentCursorPayload = {
    s: PAYMENT_CURSOR_SCOPE,
    t: position.createdAt.toISOString(),
    id: position.paymentRef,
    iat: issuedAt.toISOString(),
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodePaymentCursor(value: string, now = new Date()): PaymentCursorPosition {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as Partial<PaymentCursorPayload> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.s !== PAYMENT_CURSOR_SCOPE ||
      typeof parsed.t !== 'string' ||
      typeof parsed.id !== 'string' ||
      parsed.id.length === 0 ||
      parsed.id.length > MAX_PAYMENT_REF_LENGTH ||
      typeof parsed.iat !== 'string'
    ) {
      throw new Error('invalid cursor payload');
    }
    const createdAt = new Date(parsed.t);
    const issuedAt = new Date(parsed.iat);
    if (Number.isNaN(createdAt.getTime()) || Number.isNaN(issuedAt.getTime())) {
      throw new Error('invalid cursor payload');
    }
    if (issuedAt.getTime() - now.getTime() > PAYMENT_CURSOR_CLOCK_SKEW_MS) {
      throw new Error('invalid cursor payload');
    }
    if (now.getTime() - issuedAt.getTime() > PAYMENT_CURSOR_TTL_MS) {
      throw new BadRequestException('cursor has expired');
    }
    return { createdAt, paymentRef: parsed.id };
  } catch (error) {
    if (error instanceof BadRequestException) {
      throw error;
    }
    throw new BadRequestException('cursor is invalid');
  }
}
