import { Injectable } from '@nestjs/common';
import type { Customer, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class CustomerRepository {
  abstract save(customer: Customer): Promise<Customer>;
  abstract findById(id: string): Promise<Customer | null>;
  abstract findByPhone(phone: string): Promise<Customer | null>;
  abstract findMany(args?: Prisma.CustomerFindManyArgs): Promise<Customer[]>;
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

  create(data: Prisma.CustomerCreateInput): Promise<Customer> {
    return this.prisma.customer.create({ data });
  }
}
