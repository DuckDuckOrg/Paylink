import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { OutboxService } from '../../outbox/outbox-service.service';
import { OutboxPort, type OutboxAppendInput } from '../ports/outbox-port.port';
import { PrismaPaymentTransaction } from '../repositories/prisma-unit-of-work';
import type { PaymentTransaction } from '../unit-of-work.port';

/** Adapts the owned outbox service to the payment feature's port. */
@Injectable()
export class OutboxServiceAdapter extends OutboxPort {
  constructor(private readonly outbox: OutboxService) {
    super();
  }

  async append(input: OutboxAppendInput, transaction?: PaymentTransaction): Promise<void> {
    await this.outbox.append(
      {
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        payload: input.payload as Prisma.InputJsonValue,
        occurredAt: input.occurredAt,
      },
      transaction instanceof PrismaPaymentTransaction ? transaction.client : undefined,
    );
  }
}
