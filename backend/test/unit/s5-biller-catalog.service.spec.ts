import { NotFoundException } from '@nestjs/common';
import type { Biller, BillerService, ServiceInputField } from '@prisma/client';
import { BillerCatalogService } from '../../apps/s5-biller-integration/src/biller-catalog/biller-catalog.service';
import {
  BillerRepository,
  type BillerWithCatalog,
} from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller.repository';
import { BillerServiceRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller-service.repository';
import { ServiceInputFieldRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/service-input-field.repository';

const BILLER_A: Biller = {
  billerId: '11111111-1111-4111-8111-111111111111',
  code: 'ELECTRO',
  name: 'ElectroCo',
  protocol: 'REST_JSON',
  adapterKey: 'electroco',
  enabled: true,
  timeoutMs: 5000,
  settlementCycle: 'REAL_TIME',
  webhookSecret: 'secret-a',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};
const BILLER_B: Biller = {
  ...BILLER_A,
  billerId: '22222222-2222-4222-8222-222222222222',
  code: 'AQUA',
  name: 'AquaCo',
  enabled: false,
  webhookSecret: 'secret-b',
};
const SERVICE_A: BillerService = {
  serviceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  billerId: BILLER_A.billerId,
  code: 'PREPAID',
  name: 'Prepaid',
  enabled: true,
};
const FIELD_2: ServiceInputField = {
  fieldId: 'f2222222-2222-4222-8222-222222222222',
  serviceId: SERVICE_A.serviceId,
  fieldName: 'amount',
  dataType: 'NUMBER',
  required: true,
  validationRegex: null,
  displayOrder: 2,
};
const FIELD_1: ServiceInputField = {
  fieldId: 'f1111111-1111-4111-8111-111111111111',
  serviceId: SERVICE_A.serviceId,
  fieldName: 'meterNumber',
  dataType: 'STRING',
  required: true,
  validationRegex: '^[0-9]+$',
  displayOrder: 1,
};

class FakeBillerRepo extends BillerRepository {
  rows = [BILLER_A, BILLER_B];
  async save(biller: Biller) {
    return biller;
  }
  async findById(id: string) {
    return this.rows.find((r) => r.billerId === id) ?? null;
  }
  async findByCode(code: string) {
    return this.rows.find((r) => r.code === code) ?? null;
  }
  async findAll() {
    return this.rows.filter((r) => r.enabled);
  }
  async findMany() {
    return this.rows;
  }
  async create(): Promise<Biller> {
    throw new Error('not used');
  }
  async listCatalog(params: {
    includeDisabled: boolean;
    limit: number;
    cursor?: string;
  }): Promise<BillerWithCatalog[]> {
    const sorted = [...this.rows]
      .filter((r) => params.includeDisabled || r.enabled)
      .sort((a, b) => a.billerId.localeCompare(b.billerId));
    const start = params.cursor ? sorted.findIndex((r) => r.billerId === params.cursor) + 1 : 0;
    const page = sorted.slice(start, start + params.limit + 1);
    return page.map((b) => ({
      ...b,
      services:
        b.billerId === BILLER_A.billerId
          ? [
              {
                ...SERVICE_A,
                inputFields: [FIELD_2, FIELD_1].sort((a, c) => a.displayOrder - c.displayOrder),
              },
            ]
          : [],
    }));
  }
}
class FakeBillerServiceRepo extends BillerServiceRepository {
  rows = [SERVICE_A];
  async save(service: BillerService) {
    return service;
  }
  async findById(id: string) {
    return this.rows.find((r) => r.serviceId === id) ?? null;
  }
  async findByBiller(billerId: string) {
    return this.rows.filter((r) => r.billerId === billerId);
  }
  async findOwned(billerId: string, serviceId: string) {
    return this.rows.find((r) => r.billerId === billerId && r.serviceId === serviceId) ?? null;
  }
  async findMany() {
    return this.rows;
  }
  async create(): Promise<BillerService> {
    throw new Error('not used');
  }
}
class FakeFieldRepo extends ServiceInputFieldRepository {
  rows = [FIELD_2, FIELD_1];
  async save(field: ServiceInputField) {
    return field;
  }
  async findByService(serviceId: string) {
    return this.rows
      .filter((r) => r.serviceId === serviceId)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }
  async findById() {
    return null;
  }
  async findMany() {
    return this.rows;
  }
  async create(): Promise<ServiceInputField> {
    throw new Error('not used');
  }
}

function build() {
  return new BillerCatalogService(
    new FakeBillerRepo(),
    new FakeBillerServiceRepo(),
    new FakeFieldRepo(),
  );
}

describe('S5-CATALOG-01 - listBillers', () => {
  it('S5-CATALOG-01 - list billers returns active only by default', async () => {
    const svc = build();
    const res = await svc.listBillers({ limit: 25 });
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      billerId: BILLER_A.billerId,
      code: 'ELECTRO',
      enabled: true,
    });
    expect((res.items[0] as any).webhookSecret).toBeUndefined();
    expect(res.nextCursor).toBeNull();
  });

  it('S5-CATALOG-01 - includeDisabled returns disabled billers', async () => {
    const svc = build();
    const res = await svc.listBillers({ includeDisabled: true, limit: 25 });
    expect(res.items.map((b: any) => b.billerId)).toEqual([BILLER_A.billerId, BILLER_B.billerId]);
  });

  it('S5-CATALOG-01 - paginates with cursor and limit', async () => {
    const svc = build();
    const first = await svc.listBillers({ includeDisabled: true, limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBe(BILLER_A.billerId);
    const second = await svc.listBillers({
      includeDisabled: true,
      limit: 1,
      cursor: first.nextCursor as string,
    });
    expect(second.items).toHaveLength(1);
    expect((second.items[0] as any).billerId).toBe(BILLER_B.billerId);
    expect(second.nextCursor).toBeNull();
  });
});

describe('S5-CATALOG-02 - getServiceFields', () => {
  it('S5-CATALOG-02 - returns ordered service fields', async () => {
    const svc = build();
    const res = await svc.getServiceFields(BILLER_A.billerId, SERVICE_A.serviceId);
    expect(res.items.map((f: any) => f.fieldName)).toEqual(['meterNumber', 'amount']);
    expect(res.items[0]).toMatchObject({
      fieldId: FIELD_1.fieldId,
      displayOrder: 1,
      required: true,
    });
  });

  it('S5-CATALOG-02 - unknown biller returns 404 problem+json', async () => {
    const svc = build();
    await expect(
      svc.getServiceFields('99999999-9999-4999-8999-999999999999', SERVICE_A.serviceId),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('S5-CATALOG-02 - unknown service returns 404 problem+json', async () => {
    const svc = build();
    await expect(
      svc.getServiceFields(BILLER_A.billerId, '99999999-9999-4999-8999-999999999999'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
