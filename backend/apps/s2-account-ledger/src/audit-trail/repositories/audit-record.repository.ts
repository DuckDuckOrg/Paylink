import { Injectable } from '@nestjs/common';
import type { AuditRecord, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuditSearchFilter } from '../dto/audit-search.filter';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class AuditRecordRepository {
  abstract append(record: AuditRecord): Promise<AuditRecord>;
  abstract findById(id: string): Promise<AuditRecord | null>;
  abstract search(filter: AuditSearchFilter): Promise<AuditRecord[]>;
  abstract findMany(args?: Prisma.AuditRecordFindManyArgs): Promise<AuditRecord[]>;
  abstract create(data: Prisma.AuditRecordCreateInput): Promise<AuditRecord>;
}

@Injectable()
export class PrismaAuditRecordRepository extends AuditRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  append(record: AuditRecord): Promise<AuditRecord> {
    return this.prisma.auditRecord.create({ data: record });
  }

  findById(id: string): Promise<AuditRecord | null> {
    return this.prisma.auditRecord.findUnique({ where: { auditId: id } });
  }

  search(filter: AuditSearchFilter): Promise<AuditRecord[]> {
    const where: Prisma.AuditRecordWhereInput = {
      ...(filter.actorType ? { actorType: filter.actorType } : {}),
      ...(filter.actorId ? { actorId: filter.actorId } : {}),
      ...(filter.action ? { action: filter.action } : {}),
      ...(filter.entityType ? { entityType: filter.entityType } : {}),
      ...(filter.entityId ? { entityId: filter.entityId } : {}),
      ...(filter.paymentRef ? { paymentRef: filter.paymentRef } : {}),
      ...(filter.from || filter.to
        ? {
            occurredAt: {
              ...(filter.from ? { gte: filter.from } : {}),
              ...(filter.to ? { lte: filter.to } : {}),
            },
          }
        : {}),
    };

    return this.prisma.auditRecord.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { auditId: 'desc' }],
      take: filter.limit ?? 50,
      ...(filter.cursor ? { cursor: { auditId: filter.cursor }, skip: 1 } : {}),
    });
  }

  findMany(args?: Prisma.AuditRecordFindManyArgs): Promise<AuditRecord[]> {
    return this.prisma.auditRecord.findMany(args);
  }

  create(data: Prisma.AuditRecordCreateInput): Promise<AuditRecord> {
    return this.prisma.auditRecord.create({ data });
  }
}
