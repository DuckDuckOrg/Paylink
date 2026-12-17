import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { AuditRecord, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { S2AuditRecordInput, S2AuditRepository } from '../ports/registration-audit.repository';

const AUDIT_RETENTION_DAYS = 7 * 365;

@Injectable()
export class PrismaRegistrationAuditRepository extends S2AuditRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  append(input: S2AuditRecordInput, tx?: Prisma.TransactionClient): Promise<AuditRecord> {
    const client = (tx ?? this.prisma) as Prisma.TransactionClient;
    const retentionUntil = new Date(input.occurredAt);
    retentionUntil.setUTCDate(retentionUntil.getUTCDate() + AUDIT_RETENTION_DAYS);
    return client.auditRecord.create({
      data: {
        auditId: randomUUID(),
        actorType: input.actorType,
        actorId: input.actorId,
        actorLabel: input.actorLabel,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        paymentRef: input.paymentRef ?? null,
        reason: input.reason ?? null,
        occurredAt: input.occurredAt,
        retentionUntil,
      },
    });
  }
}
