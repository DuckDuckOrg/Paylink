import { Injectable } from '@nestjs/common';
import type { ServiceInputField, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class ServiceInputFieldRepository {
  abstract save(field: ServiceInputField): Promise<ServiceInputField>;
  abstract findByService(serviceId: string): Promise<ServiceInputField[]>;
  abstract findById(id: string): Promise<ServiceInputField | null>;
  abstract findMany(args?: Prisma.ServiceInputFieldFindManyArgs): Promise<ServiceInputField[]>;
  abstract create(data: Prisma.ServiceInputFieldCreateInput): Promise<ServiceInputField>;
}

@Injectable()
export class PrismaServiceInputFieldRepository extends ServiceInputFieldRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(field: ServiceInputField): Promise<ServiceInputField> {
    const { fieldId, ...data } = field;
    return this.prisma.serviceInputField.upsert({
      where: { fieldId },
      update: data,
      create: field,
    });
  }

  findByService(serviceId: string): Promise<ServiceInputField[]> {
    return this.prisma.serviceInputField.findMany({
      where: { serviceId },
      orderBy: { displayOrder: 'asc' },
    });
  }

  findById(id: string): Promise<ServiceInputField | null> {
    return this.prisma.serviceInputField.findUnique({ where: { fieldId: id } });
  }
  findMany(args?: Prisma.ServiceInputFieldFindManyArgs): Promise<ServiceInputField[]> {
    return this.prisma.serviceInputField.findMany(args);
  }

  create(data: Prisma.ServiceInputFieldCreateInput): Promise<ServiceInputField> {
    return this.prisma.serviceInputField.create({ data });
  }
}
