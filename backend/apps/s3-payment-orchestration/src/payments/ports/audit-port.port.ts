import type { PaymentTransaction } from '../unit-of-work.port';

export interface AuditEntry {
  actorType: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';
  actorId: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  paymentRef?: string | null;
  reason?: string | null;
  occurredAt: Date;
}

/** Each service writes its own audit row in its own schema and transaction. */
export abstract class AuditPort {
  abstract record(entry: AuditEntry, transaction?: PaymentTransaction): Promise<void>;
}
