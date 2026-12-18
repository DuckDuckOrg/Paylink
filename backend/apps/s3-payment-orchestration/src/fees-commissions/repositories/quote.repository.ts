import { Injectable } from '@nestjs/common';
import type { Quote, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../../payments/unit-of-work.port';
import { clientFor } from '../../payments/repositories/prisma-unit-of-work';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class QuoteRepository {
  abstract save(quote: Quote): Promise<Quote>;
  abstract findById(id: string): Promise<Quote | null>;
  abstract findMany(args?: Prisma.QuoteFindManyArgs): Promise<Quote[]>;
  abstract create(data: Prisma.QuoteUncheckedCreateInput): Promise<Quote>;
  /** Compare-and-set on `consumedAt`: true exactly once per quote. */
  abstract consume(quoteId: string, now: Date, transaction?: PaymentTransaction): Promise<boolean>;
}

@Injectable()
export class PrismaQuoteRepository extends QuoteRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(quote: Quote): Promise<Quote> {
    const { quoteId, ...data } = quote;
    return this.prisma.quote.upsert({
      where: { quoteId },
      update: data,
      create: quote,
    });
  }

  findById(id: string): Promise<Quote | null> {
    return this.prisma.quote.findUnique({ where: { quoteId: id } });
  }
  findMany(args?: Prisma.QuoteFindManyArgs): Promise<Quote[]> {
    return this.prisma.quote.findMany(args);
  }

  create(data: Prisma.QuoteUncheckedCreateInput): Promise<Quote> {
    return this.prisma.quote.create({ data });
  }

  async consume(quoteId: string, now: Date, transaction?: PaymentTransaction): Promise<boolean> {
    const result = await clientFor(this.prisma, transaction).quote.updateMany({
      where: { quoteId, consumedAt: null },
      data: { consumedAt: now },
    });
    return result.count === 1;
  }
}
