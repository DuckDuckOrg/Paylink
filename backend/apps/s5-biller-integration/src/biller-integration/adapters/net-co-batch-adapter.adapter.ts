import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  BillerAdapter,
  type BillerAdapterContext,
  type BillerFieldInput,
  type BillerInquiryResult,
  type BillerPayCommand,
  type BillerPayResult,
  type BillerStatusResult,
} from './biller-adapter.adapter';
import { BatchFileRepository } from '../repositories/batch-file.repository';
import { BatchItemRepository } from '../repositories/batch-item.repository';

const cairoDay = (date: Date): Date => {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  return new Date(`${iso}T00:00:00.000Z`);
};

@Injectable()
export class NetCoBatchAdapter extends BillerAdapter {
  constructor(
    private readonly batchFiles: BatchFileRepository,
    private readonly batchItems: BatchItemRepository,
  ) {
    super();
  }

  async inquire(
    _context: BillerAdapterContext,
    _fields: BillerFieldInput[],
  ): Promise<BillerInquiryResult> {
    throw new UnprocessableEntityException({
      code: 'UNPROCESSABLE_ENTITY',
      message: 'Batch-only biller requires amountEgp on inquiry.',
    });
  }

  async pay(context: BillerAdapterContext, command: BillerPayCommand): Promise<BillerPayResult> {
    const existingItem = await this.batchItems.findByPayment?.(command.paymentRef);
    if (existingItem) {
      return { outcome: 'ENQUEUED', externalReference: existingItem.batchId };
    }

    const businessDate = cairoDay(new Date());
    let batch = await this.batchFiles.findOpen(context.billerId, businessDate);
    if (!batch) {
      const dateStr = businessDate.toISOString().slice(0, 10);
      const fileName = `netco-${dateStr}.csv`;
      batch = await this.batchFiles.create({
        biller: { connect: { billerId: context.billerId } },
        fileName,
        businessDate,
        checksum: createHash('sha256').update(fileName).digest('hex'),
        status: 'OPEN',
      });
    }

    await this.batchItems.create({
      batch: { connect: { batchId: batch.batchId } },
      paymentRef: command.paymentRef,
      rowStatus: 'SUBMITTED',
    });

    return { outcome: 'ENQUEUED', externalReference: batch.batchId };
  }

  async queryStatus(
    _context: BillerAdapterContext,
    _externalReference: string,
  ): Promise<BillerStatusResult> {
    throw new UnprocessableEntityException({
      code: 'UNPROCESSABLE_ENTITY',
      message: 'NetCo batch biller does not support live status queries.',
    });
  }
}
