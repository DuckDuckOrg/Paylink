/** Stored response replayed for a repeated idempotency key. */
export interface IdempotencyResponse {
  status: number;
  body: Record<string, unknown>;
  paymentRef?: string;
}
