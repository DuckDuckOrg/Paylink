import { Injectable } from '@nestjs/common';
import type { Quote, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class QuoteRepository {
  abstract save(quote: Quote): Promise<Quote>;
  abstract findById(id: string): Promise<Quote | null>;
  abstract findMany(args?: Prisma.QuoteFindManyArgs): Promise<Quote[]>;
  abstract create(data: Prisma.QuoteCreateInput): Promise<Quote>;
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

  create(data: Prisma.QuoteCreateInput): Promise<Quote> {
    return this.prisma.quote.create({ data });
  }
}
