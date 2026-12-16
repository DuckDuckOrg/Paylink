import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuthAuditPort, type AuthAuditEntry } from '../ports/auth-audit-port.port';
import type { AuthTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

/** Append-only auth audit in S1's own schema, in the caller's transaction. */
@Injectable()
export class PrismaAuthAuditRepository extends AuthAuditPort {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async record(entry: AuthAuditEntry, transaction?: AuthTransaction): Promise<void> {
    await clientFor(this.prisma, transaction).auditRecord.create({
      data: {
        auditId: randomUUID(),
        actorType: entry.actorType,
        actorId: entry.actorId,
        actorLabel: entry.actorLabel,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        reason: entry.reason ?? null,
        occurredAt: entry.occurredAt,
        retentionUntil: entry.retentionUntil,
      },
    });
  }
}
