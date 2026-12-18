import type { BillerPaymentResult } from './biller-integration-port.port';

/**
 * S5 owns the biller protocol; S3 asks for one normalized status answer by
 * payment reference. A transport failure is a `BillerIntegrationError`, never
 * a fabricated outcome.
 */
export abstract class PaymentQueryPort {
  abstract queryStatus(paymentRef: string): Promise<BillerPaymentResult>;
}
