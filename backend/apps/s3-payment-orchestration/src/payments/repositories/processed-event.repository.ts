import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

/**
 * Consumer-side dedupe: one row per `(eventId, consumer)`. The claim commits in
 * the same local transaction as the effect, so a broker redelivery has one
 * effect even when the acknowledgement was lost.
 */
export abstract class ProcessedEventRepository {
  abstract claim(
    eventId: string,
    consumer: string,
    transaction?: PaymentTransaction,
  ): Promise<boolean>;
  abstract isProcessed(eventId: string, consumer: string): Promise<boolean>;
}

@Injectable()
export class PrismaProcessedEventRepository extends ProcessedEventRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async claim(
    eventId: string,
    consumer: string,
    transaction?: PaymentTransaction,
  ): Promise<boolean> {
    const claimed = await clientFor(this.prisma, transaction).processedEvent.createMany({
      data: [{ eventId, consumer }],
      skipDuplicates: true,
    });
    return claimed.count === 1;
  }

  async isProcessed(eventId: string, consumer: string): Promise<boolean> {
    const row = await this.prisma.processedEvent.findUnique({
      where: { eventId_consumer: { eventId, consumer } },
    });
    return row !== null;
  }
}
