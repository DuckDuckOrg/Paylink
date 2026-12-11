/** Verified callback fields S5 needs to store and forward. Nothing else leaves S1. */
export interface BillerIntakeEnvelope {
  eventId: string;
  paymentRef: string;
  nonce: string;
  occurredAt: string;
  payloadHash: string;
  status: string;
  billerReference: string;
  amountEgp: string;
}

export interface BillerIntakeResult {
  duplicate: boolean;
}

/**
 * S5 owns the callback intake row and its outbox, because it owns
 * `s5_biller.biller_event`. S1 verifies the signature, then hands the envelope
 * over; it keeps no second writable copy.
 */
export abstract class BillerIntakePort {
  abstract intake(billerCode: string, envelope: BillerIntakeEnvelope): Promise<BillerIntakeResult>;
}
