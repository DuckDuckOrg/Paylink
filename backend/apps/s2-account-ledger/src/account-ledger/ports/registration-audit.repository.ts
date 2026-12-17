import type { ActorType, AuditRecord, Prisma } from '@prisma/client';

export interface S2AuditRecordInput {
  actorType: ActorType;
  actorId: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  paymentRef?: string | null;
  reason?: string | null;
  occurredAt: Date;
}

/** Repository port. The Prisma implementation lives in repositories/. */
export abstract class S2AuditRepository {
  abstract append(input: S2AuditRecordInput, tx?: Prisma.TransactionClient): Promise<AuditRecord>;
}
