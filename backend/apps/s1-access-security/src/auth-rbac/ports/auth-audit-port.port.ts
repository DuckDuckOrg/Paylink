import type { AuthTransaction } from './unit-of-work.port';
import type { ActorType } from '../entities/auth-principal.entity';

export interface AuthAuditEntry {
  actorType: ActorType;
  actorId: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string;
  occurredAt: Date;
  retentionUntil: Date;
}

/** Append-only auth audit. Written in the same transaction as the change it records. */
export abstract class AuthAuditPort {
  abstract record(entry: AuthAuditEntry, transaction?: AuthTransaction): Promise<void>;
}
