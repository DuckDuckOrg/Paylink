import { Injectable } from '@nestjs/common';
import type { AuditRecord } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { FraudTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './fraud-unit-of-work';

/** The fields an S4 admin action records; ids and defaults are generated. */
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
  retentionUntil: Date;
}

/** Append-only audit in S4's own schema; written in the same transaction as the change. */
export abstract class AuditRecordRepository {
  abstract append(entry: AuditEntry, transaction?: FraudTransaction): Promise<AuditRecord>;
}

@Injectable()
export class PrismaAuditRecordRepository extends AuditRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  append(entry: AuditEntry, transaction?: FraudTransaction): Promise<AuditRecord> {
    return clientFor(this.prisma, transaction).auditRecord.create({
      data: {
        actorType: entry.actorType,
        actorId: entry.actorId,
        actorLabel: entry.actorLabel,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        paymentRef: entry.paymentRef ?? null,
        reason: entry.reason ?? null,
        occurredAt: entry.occurredAt,
        retentionUntil: entry.retentionUntil,
      },
    });
  }
}
