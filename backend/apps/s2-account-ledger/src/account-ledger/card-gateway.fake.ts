import { Injectable } from '@nestjs/common';
import {
  CardChargeCommand,
  CardGatewayOutcome,
  CardGatewayPayloadMismatchError,
  CardGatewayPort,
} from './ports/card-gateway.port';

interface StoredCharge {
  token: string;
  amountEgp: string;
  status: CardGatewayOutcome;
}

/**
 * In-memory card gateway until the F5 integration lands. It keeps the same
 * contract: one charge per key, payload binding, and status lookup.
 */
@Injectable()
export class FakeCardGatewayAdapter extends CardGatewayPort {
  private readonly charges = new Map<string, StoredCharge>();

  async charge(command: CardChargeCommand): Promise<CardGatewayOutcome> {
    const existing = this.charges.get(command.chargeKey);
    if (existing) {
      if (existing.token !== command.token || existing.amountEgp !== command.amountEgp) {
        throw new CardGatewayPayloadMismatchError();
      }
      return existing.status;
    }

    const status: CardGatewayOutcome = command.token.startsWith('tok_decline')
      ? 'DECLINED'
      : command.token.startsWith('tok_unknown')
        ? 'UNKNOWN'
        : command.token.startsWith('tok_pending')
          ? 'PENDING'
          : 'AUTHORIZED';
    this.charges.set(command.chargeKey, {
      token: command.token,
      amountEgp: command.amountEgp,
      status,
    });
    return status;
  }

  async getStatus(chargeKey: string): Promise<CardGatewayOutcome> {
    return this.charges.get(chargeKey)?.status ?? 'NOT_FOUND';
  }
}
