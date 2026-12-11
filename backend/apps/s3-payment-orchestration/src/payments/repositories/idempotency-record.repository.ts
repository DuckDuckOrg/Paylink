import { Injectable } from '@nestjs/common';
import type { IdempotencyRecord, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class IdempotencyRecordRepository {
  abstract findById(id: string): Promise<IdempotencyRecord | null>;
  abstract findMany(args?: Prisma.IdempotencyRecordFindManyArgs): Promise<IdempotencyRecord[]>;
  abstract create(data: Prisma.IdempotencyRecordCreateInput): Promise<IdempotencyRecord>;
}

@Injectable()
export class PrismaIdempotencyRecordRepository extends IdempotencyRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<IdempotencyRecord | null> {
    return this.prisma.idempotencyRecord.findUnique({ where: { idempotencyId: id } });
  }
  findMany(args?: Prisma.IdempotencyRecordFindManyArgs): Promise<IdempotencyRecord[]> {
    return this.prisma.idempotencyRecord.findMany(args);
  }

  create(data: Prisma.IdempotencyRecordCreateInput): Promise<IdempotencyRecord> {
    return this.prisma.idempotencyRecord.create({ data });
  }
}
