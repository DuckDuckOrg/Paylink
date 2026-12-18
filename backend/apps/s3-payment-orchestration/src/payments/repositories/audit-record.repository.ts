import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuditPort, type AuditEntry } from '../ports/audit-port.port';
import type { PaymentTransaction } from '../unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

/** The only Prisma writer of `s3_payment.audit_record`. */
@Injectable()
export class PrismaAuditRecordRepository extends AuditPort {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async record(entry: AuditEntry, transaction?: PaymentTransaction): Promise<void> {
    await clientFor(this.prisma, transaction).auditRecord.create({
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
        retentionUntil: new Date(
          Date.UTC(
            entry.occurredAt.getUTCFullYear() + 7,
            entry.occurredAt.getUTCMonth(),
            entry.occurredAt.getUTCDate(),
          ),
        ),
      },
    });
  }
}
