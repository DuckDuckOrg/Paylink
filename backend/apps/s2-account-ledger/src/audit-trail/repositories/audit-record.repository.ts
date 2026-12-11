import { Injectable } from '@nestjs/common';
import type { AuditRecord, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class AuditRecordRepository {
  abstract findById(id: string): Promise<AuditRecord | null>;
  abstract findMany(args?: Prisma.AuditRecordFindManyArgs): Promise<AuditRecord[]>;
  abstract create(data: Prisma.AuditRecordCreateInput): Promise<AuditRecord>;
}

@Injectable()
export class PrismaAuditRecordRepository extends AuditRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<AuditRecord | null> {
    return this.prisma.auditRecord.findUnique({ where: { auditId: id } });
  }
  findMany(args?: Prisma.AuditRecordFindManyArgs): Promise<AuditRecord[]> {
    return this.prisma.auditRecord.findMany(args);
  }

  create(data: Prisma.AuditRecordCreateInput): Promise<AuditRecord> {
    return this.prisma.auditRecord.create({ data });
  }
}
