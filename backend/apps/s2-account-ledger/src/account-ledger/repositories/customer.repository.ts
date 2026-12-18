import { Injectable } from '@nestjs/common';
import type { Customer, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** One keyset page request; the service owns cursor encoding. */
export interface CustomerPageQuery {
  q?: string;
  verificationTier?: Customer['verificationTier'];
  accountStatus?: Customer['accountStatus'];
  after?: { createdAt: Date; customerId: string };
  /** Fetch limit + 1 to learn whether another page exists. */
  take: number;
}

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class CustomerRepository {
  abstract save(customer: Customer): Promise<Customer>;
  abstract findById(id: string): Promise<Customer | null>;
  abstract findByPhone(phone: string): Promise<Customer | null>;
  abstract findMany(args?: Prisma.CustomerFindManyArgs): Promise<Customer[]>;
  abstract findPage(query: CustomerPageQuery): Promise<Customer[]>;
  abstract create(data: Prisma.CustomerCreateInput): Promise<Customer>;
}

@Injectable()
export class PrismaCustomerRepository extends CustomerRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(customer: Customer): Promise<Customer> {
    const { customerId, ...data } = customer;
    return this.prisma.customer.upsert({
      where: { customerId },
      update: data,
      create: customer,
    });
  }

  findById(id: string): Promise<Customer | null> {
    return this.prisma.customer.findUnique({ where: { customerId: id } });
  }

  findByPhone(phone: string): Promise<Customer | null> {
    return this.prisma.customer.findUnique({ where: { phone } });
  }

  findMany(args?: Prisma.CustomerFindManyArgs): Promise<Customer[]> {
    return this.prisma.customer.findMany(args);
  }

  findPage(query: CustomerPageQuery): Promise<Customer[]> {
    const where: Prisma.CustomerWhereInput = {};
    if (query.verificationTier) where.verificationTier = query.verificationTier;
    if (query.accountStatus) where.accountStatus = query.accountStatus;
    if (query.q) {
      where.OR = [
        { phone: { startsWith: query.q } },
        { fullName: { contains: query.q, mode: 'insensitive' } },
      ];
    }
    if (query.after) {
      const { createdAt, customerId } = query.after;
      where.AND = [
        {
          OR: [{ createdAt: { lt: createdAt } }, { createdAt, customerId: { lt: customerId } }],
        },
      ];
    }

    return this.prisma.customer.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { customerId: 'desc' }],
      take: query.take,
    });
  }

  create(data: Prisma.CustomerCreateInput): Promise<Customer> {
    return this.prisma.customer.create({ data });
  }
}
