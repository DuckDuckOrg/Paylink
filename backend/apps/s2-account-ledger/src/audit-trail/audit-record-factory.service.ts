import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ActorType } from '@prisma/client';
import { AuditRetentionPolicy } from './audit-retention-policy.service';

export interface AuditRecordInput {
  actorType: ActorType;
  actorId: string;
  actorLabel?: string;
  action: string;
  entityType: string;
  entityId: string;
  paymentRef?: string | null;
  reason?: string | null;
  occurredAt?: Date;
}

export interface AuditRecordDraft {
  auditId: string;
  actorType: ActorType;
  actorId: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  paymentRef: string | null;
  reason: string | null;
  occurredAt: Date;
  retentionUntil: Date;
}

/** Builds a complete audit row so callers cannot forget the retention date. */
@Injectable()
export class AuditRecordFactory {
  constructor(private readonly retention: AuditRetentionPolicy) {}

  create(input: AuditRecordInput): AuditRecordDraft {
    const occurredAt = input.occurredAt ?? new Date();
    return {
      auditId: randomUUID(),
      actorType: input.actorType,
      actorId: input.actorId,
      actorLabel: (input.actorLabel ?? `${input.actorType.toLowerCase()}:${input.actorId}`).slice(
        0,
        80,
      ),
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      paymentRef: input.paymentRef ?? null,
      reason: input.reason ?? null,
      occurredAt,
      retentionUntil: this.retention.retentionUntil(occurredAt),
    };
  }
}
