import {
  CURSOR_CLOCK_SKEW_MS,
  CURSOR_TTL_MS,
  decodeCursor,
  encodeCursor,
} from '../../common/keyset-cursor';

/** Cursors are scoped to one endpoint so they cannot be replayed elsewhere. */
export type PaymentCursorScope = 'payments.search';

/** Opaque cursor over the `(createdAt, paymentRef)` keyset position. */
export interface PaymentCursorPosition {
  createdAt: Date;
  paymentRef: string;
}

export const PAYMENT_CURSOR_SCOPE: PaymentCursorScope = 'payments.search';
export const PAYMENT_CURSOR_TTL_MS = CURSOR_TTL_MS;
export const PAYMENT_CURSOR_CLOCK_SKEW_MS = CURSOR_CLOCK_SKEW_MS;

/** Thin typed wrapper over the shared keyset codec. */
export function encodePaymentCursor(
  position: PaymentCursorPosition,
  issuedAt = new Date(),
): string {
  return encodeCursor(
    PAYMENT_CURSOR_SCOPE,
    { at: position.createdAt, id: position.paymentRef },
    issuedAt,
  );
}

export function decodePaymentCursor(value: string, now = new Date()): PaymentCursorPosition {
  const position = decodeCursor(PAYMENT_CURSOR_SCOPE, value, now);
  return { createdAt: position.at, paymentRef: position.id };
}
