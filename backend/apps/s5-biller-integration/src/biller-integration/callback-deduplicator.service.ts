import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { BillerRepository } from '../biller-catalog/repositories/biller.repository';
import { BillerCallbackDto } from './dto/biller-callback.dto';
import { BillerEventRepository } from './repositories/biller-event.repository';

/**
 * S5 owns the callback intake: `biller_event` is keyed by
 * `(billerId, eventId)` and the nonce is unique, so a replay stores nothing.
 */
@Injectable()
export class CallbackDeduplicator {
  constructor(
    private readonly billers: BillerRepository,
    private readonly events: BillerEventRepository,
  ) {}

  async intake(billerCode: string, callback: BillerCallbackDto): Promise<{ duplicate: boolean }> {
    const biller = await this.billers.findByCode(billerCode);
    if (!biller) {
      throw new NotFoundException(`unknown biller ${billerCode}`);
    }

    const result = await this.events.recordIntake({
      billerId: biller.billerId,
      eventId: callback.eventId,
      nonce: callback.nonce,
      payloadHash: callback.payloadHash,
      paymentRef: callback.paymentRef,
      eventAt: new Date(callback.occurredAt),
      outbox: {
        eventType: 'biller.callback.received',
        aggregateType: 'BillerEvent',
        aggregateId: callback.eventId,
        payload: {
          billerCode,
          eventId: callback.eventId,
          paymentRef: callback.paymentRef,
          status: callback.status,
          billerReference: callback.billerReference,
          amountEgp: callback.amountEgp,
          occurredAt: callback.occurredAt,
        },
      },
    });

    if (result === 'replay') {
      // Same nonce, different event: a captured delivery was replayed.
      throw new UnauthorizedException('callback nonce reused');
    }

    return { duplicate: result === 'duplicate' };
  }
}
