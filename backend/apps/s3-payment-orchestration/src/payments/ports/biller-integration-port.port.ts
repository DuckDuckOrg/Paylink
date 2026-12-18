export interface BillerFieldPayload {
  fieldName: string;
  value: string;
}

export interface BillerInquireInput {
  billerId: string;
  serviceId: string;
  fields: BillerFieldPayload[];
}

export interface BillerInquireOutput {
  amountEgp: string;
  currency: 'EGP';
}

export interface BillerPayInput {
  paymentRef: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  fields: BillerFieldPayload[];
}

export interface BillerPayOutput {
  outcome: 'SUCCESS' | 'REFUSAL' | 'TIMEOUT' | 'ACCEPTED' | 'ENQUEUED' | 'ERROR';
  externalReference?: string;
  reason?: string;
}

export interface BillerStatusQueryInput {
  paymentRef: string;
  billerId: string;
  serviceId: string;
  externalReference: string;
}

export interface BillerStatusQueryOutput {
  outcome: 'SUCCESS' | 'REFUSAL' | 'PENDING' | 'TIMEOUT' | 'ERROR';
  externalReference?: string;
  reason?: string;
}

export abstract class BillerIntegrationPort {
  abstract inquire(input: BillerInquireInput): Promise<BillerInquireOutput>;
  abstract pay(input: BillerPayInput): Promise<BillerPayOutput>;
  abstract queryStatus(input: BillerStatusQueryInput): Promise<BillerStatusQueryOutput>;
}
