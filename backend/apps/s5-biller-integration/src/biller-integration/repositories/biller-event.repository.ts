import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { BillerEvent, BillerEventStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface BillerEventIntake {
  billerId: string;
  eventId: string;
  nonce: string;
  payloadHash: string;
  paymentRef: string;
  eventAt: Date;
  outbox: {
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Prisma.InputJsonValue;
  };
}

export type BillerEventIntakeResult = 'stored' | 'duplicate' | 'replay';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BillerEventRepository {
  /** Row primitive only: dedupes by the composite PK and writes no outbox row. */
  abstract insertIfAbsent(event: BillerEvent): Promise<BillerEvent>;
  abstract findByBillerAndEvent(
    billerId: string,
    billerEventId: string,
  ): Promise<BillerEvent | null>;
  abstract markStatus(billerId: string, eventId: string, status: BillerEventStatus): Promise<void>;
  abstract findMany(args?: Prisma.BillerEventFindManyArgs): Promise<BillerEvent[]>;
  abstract create(data: Prisma.BillerEventCreateInput): Promise<BillerEvent>;
  /**
   * One local transaction: the intake row and its outbox row commit together.
   * A repeated `(billerId, eventId)` or nonce is a replay, not a second row.
   */
  abstract recordIntake(intake: BillerEventIntake): Promise<BillerEventIntakeResult>;
}

@Injectable()
export class PrismaBillerEventRepository extends BillerEventRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async insertIfAbsent(event: BillerEvent): Promise<BillerEvent> {
    try {
      return await this.prisma.billerEvent.create({ data: event });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.findByBillerAndEvent(event.billerId, event.eventId);
        if (existing) {
          return existing;
        }
      }
      throw error;
    }
  }

  findByBillerAndEvent(billerId: string, billerEventId: string): Promise<BillerEvent | null> {
    return this.prisma.billerEvent.findUnique({
      where: { billerId_eventId: { billerId, eventId: billerEventId } },
    });
  }

  async markStatus(billerId: string, eventId: string, status: BillerEventStatus): Promise<void> {
    await this.prisma.billerEvent.update({
      where: { billerId_eventId: { billerId, eventId } },
      data: {
        status,
        ...(status === 'CONSUMED' ? { consumedAt: new Date() } : {}),
      },
    });
  }

  findMany(args?: Prisma.BillerEventFindManyArgs): Promise<BillerEvent[]> {
    return this.prisma.billerEvent.findMany(args);
  }

  create(data: Prisma.BillerEventCreateInput): Promise<BillerEvent> {
    return this.prisma.billerEvent.create({ data });
  }

  async recordIntake(intake: BillerEventIntake): Promise<BillerEventIntakeResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.billerEvent.findUnique({
          where: { billerId_eventId: { billerId: intake.billerId, eventId: intake.eventId } },
        });
        if (existing) {
          return 'duplicate';
        }

        await tx.billerEvent.create({
          data: {
            billerId: intake.billerId,
            eventId: intake.eventId,
            nonce: intake.nonce,
            payloadHash: intake.payloadHash,
            paymentRef: intake.paymentRef,
            eventAt: intake.eventAt,
            signatureVerifiedAt: new Date(),
            status: 'RECEIVED',
          },
        });
        await tx.outboxEvent.create({
          data: {
            ...intake.outbox,
            occurredAt: new Date(),
            status: 'PENDING',
            attempts: 0,
          },
        });
        return 'stored';
      });
    } catch (error) {
      // A unique nonce that is not the same event is a replay: the first
      // delivery already stored it. Event-id duplicates are caught above.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        return 'replay';
      }
      throw error;
    }
  }
}
