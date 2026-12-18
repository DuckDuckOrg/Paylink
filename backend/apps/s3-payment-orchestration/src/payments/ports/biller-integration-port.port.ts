import type { BillerServiceDescriptor } from './biller-catalog-port.port';

export interface FieldValue {
  fieldName: string;
  value: string;
}

export interface BillerInquiryResult {
  reference?: string;
  amountEgp?: string;
  code?: string;
  message?: string;
}

export type BillerPaymentOutcome = 'SUCCESS' | 'REFUSED' | 'PENDING';

export interface BillerPaymentResult {
  outcome: BillerPaymentOutcome;
  reference?: string;
  code?: string;
  message?: string;
}

export interface BillerPayInput {
  paymentRef: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  fields: FieldValue[];
}

export type BillerFailureKind = 'TIMEOUT' | 'TRANSPORT' | 'NOT_DISPATCHED';

/** A call that did not produce an authoritative biller answer. */
export class BillerIntegrationError extends Error {
  constructor(
    readonly kind: BillerFailureKind,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'BillerIntegrationError';
  }
}

/**
 * S5 owns adapters, protocol details and resilience. S3 only asks for an
 * inquiry, a dispatch or a status query and sees a normalized result.
 */
export abstract class BillerIntegrationPort {
  abstract inquire(
    billerId: string,
    serviceId: string,
    fields: FieldValue[],
  ): Promise<BillerInquiryResult>;

  /**
   * Cheap pre-flight that can prove nothing will be sent (unknown adapter,
   * open breaker). It runs before T4; throwing `NOT_DISPATCHED` there is what
   * makes T19 legal.
   */
  async assertDispatchable(_descriptor: BillerServiceDescriptor): Promise<void> {
    return;
  }

  abstract pay(input: BillerPayInput): Promise<BillerPaymentResult>;
  abstract queryStatus(paymentRef: string): Promise<BillerPaymentResult>;
}
