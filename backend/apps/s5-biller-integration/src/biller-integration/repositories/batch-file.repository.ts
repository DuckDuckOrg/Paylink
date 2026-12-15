import { Injectable } from '@nestjs/common';
import type { BatchFile, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BatchFileRepository {
  abstract save(file: BatchFile): Promise<BatchFile>;
  abstract findOpen(billerId: string, businessDate: Date): Promise<BatchFile | null>;
  abstract findById(id: string): Promise<BatchFile | null>;
  abstract findMany(args?: Prisma.BatchFileFindManyArgs): Promise<BatchFile[]>;
  abstract create(data: Prisma.BatchFileCreateInput): Promise<BatchFile>;
}

@Injectable()
export class PrismaBatchFileRepository extends BatchFileRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(file: BatchFile): Promise<BatchFile> {
    const { batchId, ...data } = file;
    return this.prisma.batchFile.upsert({
      where: { batchId },
      update: data,
      create: file,
    });
  }

  findOpen(billerId: string, businessDate: Date): Promise<BatchFile | null> {
    return this.prisma.batchFile.findFirst({
      where: { billerId, businessDate, status: 'OPEN' },
      orderBy: { batchId: 'asc' },
    });
  }

  findById(id: string): Promise<BatchFile | null> {
    return this.prisma.batchFile.findUnique({ where: { batchId: id } });
  }
  findMany(args?: Prisma.BatchFileFindManyArgs): Promise<BatchFile[]> {
    return this.prisma.batchFile.findMany(args);
  }

  create(data: Prisma.BatchFileCreateInput): Promise<BatchFile> {
    return this.prisma.batchFile.create({ data });
  }
}
