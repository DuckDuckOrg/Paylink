import type { Payment, PaymentActorType } from '@prisma/client';

/** The payment fields every read route returns; money is a decimal string. */
export interface PaymentView {
  paymentRef: string;
  customerId: string;
  agentId: string | null;
  walletId: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  feeEgp: string;
  totalEgp: string;
  state: Payment['state'];
  stateVersion: number;
  actorType: PaymentActorType;
  actorId: string;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  refundDeadline: string | null;
  nextAction: string | null;
}

export function toPaymentView(payment: Payment): PaymentView {
  return {
    paymentRef: payment.paymentRef,
    customerId: payment.customerId,
    agentId: payment.agentId,
    walletId: payment.walletId,
    billerId: payment.billerId,
    serviceId: payment.serviceId,
    amountEgp: payment.amountEgp.toFixed(2),
    feeEgp: payment.feeEgp.toFixed(2),
    totalEgp: payment.totalEgp.toFixed(2),
    state: payment.state,
    stateVersion: payment.stateVersion,
    actorType: payment.actorType,
    actorId: payment.actorId,
    rejectionReason: payment.rejectionReason,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
    completedAt: payment.completedAt?.toISOString() ?? null,
    refundDeadline: payment.refundDeadline?.toISOString() ?? null,
    nextAction:
      payment.state === 'UNKNOWN'
        ? 'Awaiting biller confirmation; funds remain held.'
        : payment.state === 'PENDINGBATCH'
          ? 'Queued for the NetCo batch; funds remain held.'
          : payment.state === 'SENTTOBILLER'
            ? 'Awaiting settlement.'
            : null,
  };
}
