export interface BillerFieldInput {
  fieldName: string;
  value: string;
}

export interface BillerAdapterContext {
  billerId: string;
  billerCode: string;
  serviceCode: string;
  timeoutMs: number;
}

export interface BillerInquiryResult {
  amountEgp: string;
  currency: 'EGP';
}

export interface BillerPayCommand {
  paymentRef: string;
  amountEgp: string;
  fields: BillerFieldInput[];
}

export interface BillerPayResult {
  outcome: 'SUCCESS' | 'REFUSAL' | 'TIMEOUT' | 'ACCEPTED' | 'ENQUEUED' | 'ERROR';
  externalReference?: string;
  reason?: string;
}

export interface BillerStatusResult {
  outcome: 'SUCCESS' | 'REFUSAL' | 'PENDING' | 'TIMEOUT' | 'ERROR';
  externalReference?: string;
  reason?: string;
}

export abstract class BillerAdapter {
  abstract inquire(
    context: BillerAdapterContext,
    fields: BillerFieldInput[],
  ): Promise<BillerInquiryResult>;

  abstract pay(context: BillerAdapterContext, command: BillerPayCommand): Promise<BillerPayResult>;

  abstract queryStatus(
    context: BillerAdapterContext,
    externalReference: string,
  ): Promise<BillerStatusResult>;
}
