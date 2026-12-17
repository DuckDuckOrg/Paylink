import { Injectable, NotFoundException, NotImplementedException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { BillerRepository } from './repositories/biller.repository';
import { BillerServiceRepository } from './repositories/biller-service.repository';
import { ServiceInputFieldRepository } from './repositories/service-input-field.repository';
import type {
  BillersQueryDto,
  CreateBillerRequestDto,
  UpdateBillerRequestDto,
} from './dto/billers.dto';

type BillerWithCatalog = Prisma.BillerGetPayload<{
  include: { services: { include: { inputFields: true } } };
}>;

@Injectable()
export class BillerCatalogService {
  constructor(
    protected readonly repository: BillerRepository,
    protected readonly serviceRepository: BillerServiceRepository,
    protected readonly fieldRepository: ServiceInputFieldRepository,
  ) {}

  async listBillers(query: BillersQueryDto) {
    const limit = query.limit ?? 25;
    const rows = await this.repository.listCatalog({
      includeDisabled: query.includeDisabled === true,
      limit,
      cursor: query.cursor,
    });
    const items = rows.slice(0, limit).map((row) => this.toBiller(row));
    return { items, nextCursor: rows.length > limit ? items[items.length - 1]!.billerId : null };
  }

  async getServiceFields(billerId: string, serviceId: string) {
    const biller = await this.repository.findById(billerId);
    if (!biller) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller not found.' });
    }
    const service = await this.serviceRepository.findOwned(billerId, serviceId);
    if (!service) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller service not found.' });
    }
    const fields = await this.fieldRepository.findByService(serviceId);
    return { items: fields.map((field) => this.toField(field)) };
  }

  async createBiller(_request: CreateBillerRequestDto): Promise<never> {
    throw new NotImplementedException('billers.create');
  }

  async updateBiller(_billerId: string, _request: UpdateBillerRequestDto): Promise<never> {
    throw new NotImplementedException('billers.update');
  }

  async disableBiller(_billerId: string): Promise<never> {
    throw new NotImplementedException('billers.disable');
  }

  /**
   * Internal read for S1. The secret stays in S5; S1 keeps no writable copy.
   * A biller without a secret cannot receive callbacks.
   */
  async webhookSecret(code: string): Promise<{ secret: string }> {
    const biller = await this.repository.findByCode(code);
    if (!biller?.webhookSecret) {
      throw new NotFoundException(`biller ${code} has no webhook secret`);
    }
    return { secret: biller.webhookSecret };
  }

  private toBiller(biller: BillerWithCatalog) {
    return {
      billerId: biller.billerId,
      code: biller.code,
      name: biller.name,
      protocol: biller.protocol,
      adapterKey: biller.adapterKey,
      enabled: biller.enabled,
      timeoutMs: biller.timeoutMs,
      settlementCycle: biller.settlementCycle,
      services: biller.services.map((service) => ({
        serviceId: service.serviceId,
        code: service.code,
        name: service.name,
        enabled: service.enabled,
        fields: service.inputFields.map((field) => this.toField(field)),
      })),
      createdAt: biller.createdAt.toISOString(),
      updatedAt: biller.updatedAt.toISOString(),
    };
  }

  private toField(field: {
    fieldId: string;
    fieldName: string;
    dataType: string;
    required: boolean;
    validationRegex: string | null;
    displayOrder: number;
  }) {
    return {
      fieldId: field.fieldId,
      fieldName: field.fieldName,
      dataType: field.dataType,
      required: field.required,
      validationRegex: field.validationRegex ?? null,
      displayOrder: field.displayOrder,
    };
  }
}
