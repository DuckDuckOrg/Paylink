import { Injectable } from '@nestjs/common';
import type { BatchItem, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BatchItemRepository {
  abstract save(item: BatchItem): Promise<BatchItem>;
  abstract findByFile(batchFileId: string): Promise<BatchItem[]>;
  abstract findByPayment(paymentRef: string): Promise<BatchItem | null>;
  abstract findById(id: string): Promise<BatchItem | null>;
  abstract findMany(args?: Prisma.BatchItemFindManyArgs): Promise<BatchItem[]>;
  abstract create(data: Prisma.BatchItemCreateInput): Promise<BatchItem>;
}

@Injectable()
export class PrismaBatchItemRepository extends BatchItemRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(item: BatchItem): Promise<BatchItem> {
    const { batchItemId, ...data } = item;
    return this.prisma.batchItem.upsert({
      where: { batchItemId },
      update: data,
      create: item,
    });
  }

  findByFile(batchFileId: string): Promise<BatchItem[]> {
    return this.prisma.batchItem.findMany({
      where: { batchId: batchFileId },
      orderBy: { batchItemId: 'asc' },
    });
  }

  findByPayment(paymentRef: string): Promise<BatchItem | null> {
    return this.prisma.batchItem.findUnique({ where: { paymentRef } });
  }

  findById(id: string): Promise<BatchItem | null> {
    return this.prisma.batchItem.findUnique({ where: { batchItemId: id } });
  }
  findMany(args?: Prisma.BatchItemFindManyArgs): Promise<BatchItem[]> {
    return this.prisma.batchItem.findMany(args);
  }

  create(data: Prisma.BatchItemCreateInput): Promise<BatchItem> {
    return this.prisma.batchItem.create({ data });
  }
}
