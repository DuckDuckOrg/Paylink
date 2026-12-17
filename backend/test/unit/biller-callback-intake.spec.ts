import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Biller, BillerEvent } from '@prisma/client';
import {
  BillerRepository,
  type BillerWithCatalog,
} from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller.repository';
import { CallbackDeduplicator } from '../../apps/s5-biller-integration/src/biller-integration/callback-deduplicator.service';
import type { BillerCallbackDto } from '../../apps/s5-biller-integration/src/biller-integration/dto/biller-callback.dto';
import {
  BillerEventIntake,
  BillerEventRepository,
} from '../../apps/s5-biller-integration/src/biller-integration/repositories/biller-event.repository';

class FakeBillers extends BillerRepository {
  readonly rows = [{ billerId: 'b-1', code: 'topupnet' }];

  async save(biller: Biller): Promise<Biller> {
    return biller;
  }

  async findAll(): Promise<Biller[]> {
    return [];
  }

  async findById(): Promise<Biller | null> {
    return null;
  }

  async findByCode(code: string): Promise<Biller | null> {
    return (this.rows.find((row) => row.code === code) ?? null) as Biller | null;
  }

  async findMany(): Promise<Biller[]> {
    return [];
  }
  async create(): Promise<Biller> {
    throw new Error('not used');
  }
  async listCatalog(): Promise<BillerWithCatalog[]> {
    return [];
  }
}

class FakeBillerEvents extends BillerEventRepository {
  readonly intakes: BillerEventIntake[] = [];

  async insertIfAbsent(event: BillerEvent): Promise<BillerEvent> {
    return event;
  }

  async findByBillerAndEvent(): Promise<BillerEvent | null> {
    return null;
  }

  async markStatus(): Promise<void> {}

  async findMany(): Promise<never[]> {
    return [];
  }

  async create(): Promise<never> {
    throw new Error('not used');
  }

  async recordIntake(intake: BillerEventIntake): Promise<'stored' | 'duplicate' | 'replay'> {
    if (this.intakes.some((row) => row.eventId === intake.eventId)) {
      return 'duplicate';
    }
    if (this.intakes.some((row) => row.nonce === intake.nonce)) {
      return 'replay';
    }
    this.intakes.push(intake);
    return 'stored';
  }
}

const callback: BillerCallbackDto = {
  eventId: 'evt-1',
  paymentRef: 'PL-1',
  nonce: 'n-1',
  occurredAt: '2026-12-11T08:00:00.000Z',
  payloadHash: 'a'.repeat(64),
  status: 'SUCCESS',
  billerReference: 'B-1',
  amountEgp: '100.00',
};

function build() {
  const events = new FakeBillerEvents();
  const service = new CallbackDeduplicator(new FakeBillers(), events);
  return { events, service };
}

describe('S5 callback intake - one durable row per provider event', () => {
  it('stores the intake and its outbox message for a new callback', async () => {
    const { events, service } = build();

    await expect(service.intake('topupnet', callback)).resolves.toEqual({ duplicate: false });

    expect(events.intakes).toHaveLength(1);
    expect(events.intakes[0].billerId).toBe('b-1');
    expect(events.intakes[0].outbox.eventType).toBe('biller.callback.received');
    expect(events.intakes[0].outbox.payload).toMatchObject({
      paymentRef: 'PL-1',
      status: 'SUCCESS',
    });
  });

  it('acknowledges a repeated event id without a second row', async () => {
    const { events, service } = build();

    await service.intake('topupnet', callback);
    await expect(service.intake('topupnet', callback)).resolves.toEqual({ duplicate: true });
    expect(events.intakes).toHaveLength(1);
  });

  it('treats a reused nonce with a new event id as a replay', async () => {
    const { events, service } = build();

    await service.intake('topupnet', callback);
    await expect(
      service.intake('topupnet', { ...callback, eventId: 'evt-2' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(events.intakes).toHaveLength(1);
  });

  it('rejects a biller that is not configured', async () => {
    const { service } = build();

    await expect(service.intake('unknown', callback)).rejects.toBeInstanceOf(NotFoundException);
  });
});
