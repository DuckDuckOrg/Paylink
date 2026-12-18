import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Biller, BillerService, ServiceInputField } from '@prisma/client';
import { BillerCatalogService } from '../../apps/s5-biller-integration/src/biller-catalog/biller-catalog.service';
import { BillerValidator } from '../../apps/s5-biller-integration/src/biller-catalog/biller-validator.service';
import type {
  AuditEntryCommand,
  BillerWriteResult,
  BillerView,
  CreateBillerCommand,
  IdempotencyClaimCommand,
  UpdateBillerCommand,
} from '../../apps/s5-biller-integration/src/biller-catalog/domain/biller-catalog-command';
import {
  BillerRepository,
  type BillerWithCatalog,
} from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller.repository';
import { BillerCatalogWriter } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller-catalog-writer.repository';
import { BillerServiceRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller-service.repository';
import { ServiceInputFieldRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/service-input-field.repository';

const ACTOR = {
  actorId: '33333333-3333-4333-8333-333333333333',
  actorType: 'STAFF',
};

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

const VIEW: BillerView = {
  billerId: BILLER_A.billerId,
  code: BILLER_A.code,
  name: BILLER_A.name,
  protocol: 'REST_JSON',
  adapterKey: BILLER_A.adapterKey,
  enabled: true,
  timeoutMs: BILLER_A.timeoutMs,
  settlementCycle: 'REAL_TIME',
  services: [
    {
      serviceId: SERVICE_A.serviceId,
      code: SERVICE_A.code,
      name: SERVICE_A.name,
      enabled: true,
      fields: [FIELD_1, FIELD_2].map((field) => ({
        fieldId: field.fieldId,
        fieldName: field.fieldName,
        dataType: field.dataType,
        required: field.required,
        validationRegex: field.validationRegex,
        displayOrder: field.displayOrder,
      })),
    },
  ],
  createdAt: BILLER_A.createdAt.toISOString(),
  updatedAt: BILLER_A.updatedAt.toISOString(),
};

const CREATE_REQUEST = {
  code: 'GASCO',
  name: 'GasCo',
  protocol: 'REST_JSON' as const,
  adapterKey: 'gasco',
  timeoutMs: 5000,
  settlementCycle: 'REAL_TIME' as const,
  services: [
    {
      code: 'GAS',
      name: 'Gas bill',
      enabled: true,
      fields: [
        {
          fieldName: 'meterNumber',
          dataType: 'STRING' as const,
          required: true,
          validationRegex: '^GAS-[0-9]{5}$',
          displayOrder: 1,
        },
      ],
    },
  ],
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

class FakeWriter extends BillerCatalogWriter {
  created: Array<{
    command: CreateBillerCommand;
    audit: AuditEntryCommand;
    idempotency?: IdempotencyClaimCommand;
  }> = [];
  updated: Array<{
    billerId: string;
    command: UpdateBillerCommand;
    audit: AuditEntryCommand;
  }> = [];
  disabled: Array<{ billerId: string; audit: AuditEntryCommand }> = [];
  createResult: () => Promise<BillerWriteResult> = async () => ({
    biller: VIEW,
    replayed: false,
  });
  updateResult: () => Promise<BillerView | null> = async () => VIEW;
  disableResult: () => Promise<BillerView | null> = async () => ({ ...VIEW, enabled: false });

  async create(input: {
    command: CreateBillerCommand;
    audit: AuditEntryCommand;
    idempotency?: IdempotencyClaimCommand;
  }): Promise<BillerWriteResult> {
    this.created.push(input);
    return this.createResult();
  }

  async update(input: {
    billerId: string;
    command: UpdateBillerCommand;
    audit: AuditEntryCommand;
  }): Promise<BillerView | null> {
    this.updated.push(input);
    return this.updateResult();
  }

  async disable(input: { billerId: string; audit: AuditEntryCommand }): Promise<BillerView | null> {
    this.disabled.push(input);
    return this.disableResult();
  }
}

function build() {
  const repository = new FakeBillerRepo();
  const writer = new FakeWriter();
  const service = new BillerCatalogService(
    repository,
    new FakeBillerServiceRepo(),
    new FakeFieldRepo(),
    writer,
    new BillerValidator(),
  );
  return { service, repository, writer };
}

describe('S5-CATALOG-01 - listBillers', () => {
  it('S5-CATALOG-01 - list billers returns active only by default', async () => {
    const { service } = build();
    const res = await service.listBillers({ limit: 25 });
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
    const { service } = build();
    const res = await service.listBillers({ includeDisabled: true, limit: 25 });
    expect(res.items.map((b: any) => b.billerId)).toEqual([BILLER_A.billerId, BILLER_B.billerId]);
  });

  it('S5-CATALOG-01 - paginates with cursor and limit', async () => {
    const { service } = build();
    const first = await service.listBillers({ includeDisabled: true, limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBe(BILLER_A.billerId);
    const second = await service.listBillers({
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
    const { service } = build();
    const res = await service.getServiceFields(BILLER_A.billerId, SERVICE_A.serviceId);
    expect(res.items.map((f: any) => f.fieldName)).toEqual(['meterNumber', 'amount']);
    expect(res.items[0]).toMatchObject({
      fieldId: FIELD_1.fieldId,
      displayOrder: 1,
      required: true,
    });
  });

  it('S5-CATALOG-02 - unknown biller returns 404 problem+json', async () => {
    const { service } = build();
    await expect(
      service.getServiceFields('99999999-9999-4999-8999-999999999999', SERVICE_A.serviceId),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('S5-CATALOG-02 - unknown service returns 404 problem+json', async () => {
    const { service } = build();
    await expect(
      service.getServiceFields(BILLER_A.billerId, '99999999-9999-4999-8999-999999999999'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('S5-CATALOG-03 - createBiller', () => {
  it('S5-CATALOG-03 - creates the biller tree and returns the public view', async () => {
    const { service, writer } = build();

    await expect(service.createBiller(CREATE_REQUEST, ACTOR)).resolves.toEqual(VIEW);

    expect(writer.created).toHaveLength(1);
    expect(writer.created[0]!.command).toMatchObject({
      code: 'GASCO',
      services: [{ code: 'GAS', fields: [{ fieldName: 'meterNumber', displayOrder: 1 }] }],
    });
    expect(writer.created[0]!.audit).toMatchObject({
      actorId: ACTOR.actorId,
      actorType: 'STAFF',
      action: 'ADMIN_CREATE_BILLER',
      entityType: 'biller',
    });
    expect(writer.created[0]!.idempotency).toBeUndefined();
  });

  it('S5-CATALOG-03 - rejects a request without verified actor context', async () => {
    const { service, writer } = build();

    await expect(service.createBiller(CREATE_REQUEST)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(writer.created).toHaveLength(0);
  });

  it('S5-CATALOG-03 - duplicate field names are a 422', async () => {
    const { service, writer } = build();
    const request = {
      ...CREATE_REQUEST,
      services: [
        {
          ...CREATE_REQUEST.services[0]!,
          fields: [
            CREATE_REQUEST.services[0]!.fields[0]!,
            { ...CREATE_REQUEST.services[0]!.fields[0]!, displayOrder: 2 },
          ],
        },
      ],
    };

    await expect(service.createBiller(request, ACTOR)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(writer.created).toHaveLength(0);
  });

  it('S5-CATALOG-03 - an invalid validationRegex is a 422', async () => {
    const { service, writer } = build();
    const request = {
      ...CREATE_REQUEST,
      services: [
        {
          ...CREATE_REQUEST.services[0]!,
          fields: [{ ...CREATE_REQUEST.services[0]!.fields[0]!, validationRegex: '([' }],
        },
      ],
    };

    await expect(service.createBiller(request, ACTOR)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(writer.created).toHaveLength(0);
  });

  it('S5-CATALOG-03 - a duplicate biller code surfaces as 409', async () => {
    const { service, writer } = build();
    writer.createResult = async () => {
      throw new ConflictException({ code: 'DUPLICATE_RESOURCE', message: 'duplicate' });
    };

    await expect(service.createBiller(CREATE_REQUEST, ACTOR)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('S5-CATALOG-03 - an Idempotency-Key becomes a scoped claim bound to the payload hash', async () => {
    const { service, writer } = build();

    await service.createBiller(CREATE_REQUEST, ACTOR, 'key-12345678');

    const claim = writer.created[0]!.idempotency;
    expect(claim).toMatchObject({
      actorType: 'STAFF',
      actorId: ACTOR.actorId,
      endpoint: 'POST /admin/billers',
      idempotencyKey: 'key-12345678',
    });
    expect(claim?.payloadHash).toMatch(/^[0-9a-f]{64}$/);
    expect(claim?.retentionUntil.getFullYear()).toBe(new Date().getFullYear() + 7);
  });

  it('S5-CATALOG-03 - a reused key with another payload is a 409', async () => {
    const { service, writer } = build();
    writer.createResult = async () => {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'different payload',
      });
    };

    await expect(service.createBiller(CREATE_REQUEST, ACTOR, 'key-12345678')).rejects.toMatchObject(
      { response: { code: 'IDEMPOTENCY_KEY_REUSED' } },
    );
  });

  it('S5-CATALOG-03 - a replay returns the stored response', async () => {
    const { service, writer } = build();
    writer.createResult = async () => ({ biller: VIEW, replayed: true });

    await expect(service.createBiller(CREATE_REQUEST, ACTOR, 'key-12345678')).resolves.toEqual(
      VIEW,
    );
  });
});

describe('S5-CATALOG-04 - updateBiller', () => {
  it('S5-CATALOG-04 - updates metadata and writes an audit row', async () => {
    const { service, writer } = build();
    writer.updateResult = async () => ({ ...VIEW, name: 'GasCo 2', timeoutMs: 9000 });

    const result = await service.updateBiller(
      BILLER_A.billerId,
      { name: 'GasCo 2', timeoutMs: 9000 },
      ACTOR,
    );

    expect(result).toMatchObject({ name: 'GasCo 2', timeoutMs: 9000 });
    expect(writer.updated[0]).toMatchObject({
      billerId: BILLER_A.billerId,
      command: { name: 'GasCo 2', timeoutMs: 9000 },
      audit: { action: 'ADMIN_UPDATE_BILLER' },
    });
  });

  it('S5-CATALOG-04 - an unknown biller is a 404', async () => {
    const { service, repository, writer } = build();
    repository.rows = [];

    await expect(
      service.updateBiller(BILLER_A.billerId, { name: 'New name' }, ACTOR),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(writer.updated).toHaveLength(0);
  });

  it('S5-CATALOG-04 - an empty patch is a 400', async () => {
    const { service } = build();

    await expect(service.updateBiller(BILLER_A.billerId, {}, ACTOR)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('S5-CATALOG-04 - a vanished biller between read and write is a 404', async () => {
    const { service, writer } = build();
    writer.updateResult = async () => null;

    await expect(
      service.updateBiller(BILLER_A.billerId, { enabled: false }, ACTOR),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('S5-CATALOG-05 - disableBiller', () => {
  it('S5-CATALOG-05 - disables the biller and audits the change', async () => {
    const { service, writer } = build();

    const result = await service.disableBiller(BILLER_A.billerId, ACTOR);

    expect(result).toMatchObject({ billerId: BILLER_A.billerId, enabled: false });
    expect(writer.disabled[0]).toMatchObject({
      billerId: BILLER_A.billerId,
      audit: { action: 'ADMIN_DISABLE_BILLER', entityType: 'biller' },
    });
  });

  it('S5-CATALOG-05 - disabling twice is idempotent', async () => {
    const { service, writer } = build();

    const first = await service.disableBiller(BILLER_A.billerId, ACTOR);
    const second = await service.disableBiller(BILLER_A.billerId, ACTOR);

    expect(first).toMatchObject({ enabled: false });
    expect(second).toMatchObject({ enabled: false });
    expect(writer.disabled).toHaveLength(2);
  });

  it('S5-CATALOG-05 - an unknown biller is a 404', async () => {
    const { service, repository, writer } = build();
    repository.rows = [];

    await expect(service.disableBiller(BILLER_A.billerId, ACTOR)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(writer.disabled).toHaveLength(0);
  });
});
