import { Injectable } from '@nestjs/common';
import type { ActorType } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { FeesTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './fees-unit-of-work';

export interface AuditEntryCommand {
  actorType: ActorType;
  actorId: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  occurredAt: Date;
  retentionUntil: Date;
}

export abstract class AuditRecordRepository {
  abstract append(entry: AuditEntryCommand, transaction?: FeesTransaction): Promise<void>;
}

@Injectable()
export class PrismaAuditRecordRepository extends AuditRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async append(entry: AuditEntryCommand, transaction?: FeesTransaction): Promise<void> {
    await clientFor(this.prisma, transaction).auditRecord.create({
      data: { ...entry, paymentRef: null },
    });
  }
}
