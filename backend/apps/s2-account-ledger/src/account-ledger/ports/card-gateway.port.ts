export interface CardChargeCommand {
  chargeKey: string;
  token: string;
  last4: string;
  amountEgp: string;
  currency: 'EGP';
}

/**
 * `NOT_FOUND` from `getStatus` is terminal only because this contract says the
 * gateway keeps completed and in-progress charges and returns NOT_FOUND only
 * when it has no record at all. `UNKNOWN` is never a definite failure.
 */
export type CardGatewayOutcome = 'AUTHORIZED' | 'DECLINED' | 'PENDING' | 'UNKNOWN' | 'NOT_FOUND';

export class CardGatewayPayloadMismatchError extends Error {
  readonly code = 'CARD_GATEWAY_PAYLOAD_MISMATCH';
  constructor() {
    super('The charge key was reused with a different card payload');
  }
}

export abstract class CardGatewayPort {
  abstract charge(command: CardChargeCommand): Promise<CardGatewayOutcome>;
  abstract getStatus(chargeKey: string): Promise<CardGatewayOutcome>;
}
