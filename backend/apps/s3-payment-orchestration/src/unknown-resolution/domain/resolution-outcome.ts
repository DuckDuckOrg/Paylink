import type { PaymentRetry, RetryKind } from '@prisma/client';
import type { PaymentView } from '../../payments/domain/payment-view';
import type { BillerPaymentResult } from '../../payments/ports/biller-integration-port.port';
import type { BusinessCalendar } from '../../payments/business-calendar.service';

export type ResolutionEvent =
  'NONE' | 'REQUERY_DUE' | 'RESULT_SUCCESS' | 'RESULT_FAILURE' | 'NO_RESULT_BY_T2';

/** What one re-query/result application decided, before the retry is advanced. */
export interface ResolutionOutcome {
  paymentRef: string;
  event: ResolutionEvent;
  result: BillerPaymentResult | null;
  resolvedAt: Date;
  retry: PaymentRetry | null;
  view?: PaymentView;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Maximum hold: a live biller is escalated at T+1 after the three bounded
 * re-queries; a NetCo batch is escalated at T+2 business days (Cairo
 * Sunday-Thursday calendar, no holiday source).
 */
export function escalationDeadline(kind: RetryKind, from: Date, calendar: BusinessCalendar): Date {
  return kind === 'BATCH_RESULT' ? calendar.plusBusinessDays(from, 2) : calendar.plusDays(from, 1);
}
