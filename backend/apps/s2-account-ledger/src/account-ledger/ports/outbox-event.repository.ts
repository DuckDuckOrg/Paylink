import type { OutboxEvent, Prisma } from '@prisma/client';

export interface S2OutboxRecord {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Prisma.InputJsonValue;
  occurredAt: Date;
}

/** Repository port. The Prisma implementation lives in repositories/. */
export abstract class S2OutboxEventRepository {
  abstract append(record: S2OutboxRecord, tx?: Prisma.TransactionClient): Promise<OutboxEvent>;
}
