import type { PaymentState, RefundRequest, RefundRequestStatus } from '@prisma/client';
import type { PaymentStateHistoryView } from './payment-history-view';
import type { PaymentView } from './payment-view';

export interface RefundRequestView {
  refundRequestId: string;
  paymentRef: string;
  status: RefundRequestStatus;
  priorState: PaymentState | null;
  refundDeadline: string;
  requestedAt: string;
  decidedAt: string | null;
  reasonCode: string | null;
}

export interface PaymentDetail extends PaymentView {
  closed: boolean;
  refundRequest: RefundRequestView | null;
  history: PaymentStateHistoryView[];
}

export function toRefundRequestView(row: RefundRequest): RefundRequestView {
  return {
    refundRequestId: row.refundRequestId,
    paymentRef: row.paymentRef,
    status: row.status,
    priorState: (row.priorState as PaymentState | null) ?? null,
    refundDeadline: row.refundDeadline.toISOString(),
    requestedAt: row.requestedAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    // S3-4 owns the persisted reason code; `last_error` is a credit-retry error.
    reasonCode: null,
  };
}
