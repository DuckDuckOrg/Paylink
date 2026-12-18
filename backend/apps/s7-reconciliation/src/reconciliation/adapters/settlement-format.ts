import { Money } from '@paylink/platform';
import type { SettlementOutcome } from '../domain/settlement';

/** Biller status text to the normalized settlement outcome. */
export function normalizeOutcome(status: string): SettlementOutcome {
  const value = status.trim().toUpperCase();
  if (['SUCCESS', 'PAID', 'COMPLETED', 'SETTLED'].includes(value)) {
    return 'SUCCESS';
  }
  if (['FAILED', 'REJECTED', 'DECLINED', 'REFUSED'].includes(value)) {
    return 'FAILED';
  }
  if (['PENDING', 'PROCESSING'].includes(value)) {
    return 'PENDING';
  }
  return 'UNKNOWN';
}

export function parseMoney(value: string, lineNo: number): Money {
  try {
    return Money.from(value.trim());
  } catch {
    throw new TypeError(`Settlement line ${lineNo} has an invalid amount`);
  }
}
