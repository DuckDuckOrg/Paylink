import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { ActorType, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { BillerValidator } from './biller-validator.service';
import { BillerCatalogCache } from './biller-catalog-cache.service';
import type {
  AuditEntryCommand,
  CreateBillerCommand,
  IdempotencyClaimCommand,
} from './domain/biller-catalog-command';
import type {
  BillersQueryDto,
  CreateBillerRequestDto,
  UpdateBillerRequestDto,
} from './dto/billers.dto';
import { BillerRepository } from './repositories/biller.repository';
import { BillerCatalogWriter } from './repositories/biller-catalog-writer.repository';
import { BillerServiceRepository } from './repositories/biller-service.repository';
import { ServiceInputFieldRepository } from './repositories/service-input-field.repository';

const ACTOR_TYPES: ActorType[] = ['CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM'];
const RETENTION_YEARS = 7;

/** Verified actor headers forwarded by the S1 gateway. */
export interface ActorContext {
  actorId?: string;
  actorType?: string;
}

interface Principal {
  actorId: string;
  actorType: ActorType;
}

type BillerWithCatalog = Prisma.BillerGetPayload<{
  include: { services: { include: { inputFields: true } } };
}>;

@Injectable()
export class BillerCatalogService {
  constructor(
    protected readonly repository: BillerRepository,
    protected readonly serviceRepository: BillerServiceRepository,
    protected readonly fieldRepository: ServiceInputFieldRepository,
    protected readonly writer: BillerCatalogWriter,
    protected readonly validator: BillerValidator,
    @Optional() protected readonly cache?: BillerCatalogCache,
  ) {}

  private async findBiller(billerId: string) {
    const key = `biller:${billerId}`;
    const cached = this.cache?.get(key);
    if (cached) {
      return cached;
    }
    const biller = await this.repository.findById(billerId);
    if (biller) {
      this.cache?.set(key, biller);
    }
    return biller;
  }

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
    const biller = await this.findBiller(billerId);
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

  async createBiller(
    request: CreateBillerRequestDto,
    actor: ActorContext = {},
    idempotencyKey?: string,
  ) {
    const principal = this.principal(actor);
    const command = this.toCommand(request);
    this.validator.validate(command);

    const result = await this.writer.create({
      command,
      audit: this.audit(principal, 'ADMIN_CREATE_BILLER', 'biller'),
      idempotency: idempotencyKey
        ? this.idempotencyClaim(principal, idempotencyKey, request)
        : undefined,
    });
    return result.biller;
  }

  async updateBiller(billerId: string, request: UpdateBillerRequestDto, actor: ActorContext = {}) {
    const principal = this.principal(actor);
    const name = request.name ?? undefined;
    const enabled = request.enabled ?? undefined;
    const timeoutMs = request.timeoutMs ?? undefined;
    if (name === undefined && enabled === undefined && timeoutMs === undefined) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'At least one of name, enabled or timeoutMs is required.',
      });
    }

    const existing = await this.repository.findById(billerId);
    if (!existing) {
      throw this.notFound();
    }

    const updated = await this.writer.update({
      billerId,
      command: { name, enabled, timeoutMs },
      audit: this.audit(principal, 'ADMIN_UPDATE_BILLER', 'biller'),
    });
    if (!updated) {
      throw this.notFound();
    }
    this.cache?.invalidate(`biller:${billerId}`);
    return updated;
  }

  async disableBiller(billerId: string, actor: ActorContext = {}) {
    const principal = this.principal(actor);
    const existing = await this.repository.findById(billerId);
    if (!existing) {
      throw this.notFound();
    }

    const disabled = await this.writer.disable({
      billerId,
      audit: this.audit(principal, 'ADMIN_DISABLE_BILLER', 'biller'),
    });
    if (!disabled) {
      throw this.notFound();
    }
    this.cache?.invalidate(`biller:${billerId}`);
    return disabled;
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

  private principal(actor: ActorContext): Principal {
    const actorType = actor.actorType as ActorType | undefined;
    if (!actor.actorId || !actorType || !ACTOR_TYPES.includes(actorType)) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Authenticated actor context is missing.',
      });
    }
    return { actorId: actor.actorId, actorType };
  }

  private audit(principal: Principal, action: string, entityType: string): AuditEntryCommand {
    const occurredAt = new Date();
    return {
      actorType: principal.actorType,
      actorId: principal.actorId,
      actorLabel: `${principal.actorType}:${principal.actorId}`,
      action,
      entityType,
      occurredAt,
      retentionUntil: this.retention(occurredAt),
    };
  }

  private idempotencyClaim(
    principal: Principal,
    idempotencyKey: string,
    request: CreateBillerRequestDto,
  ): IdempotencyClaimCommand {
    const startedAt = new Date();
    return {
      actorType: principal.actorType,
      actorId: principal.actorId,
      endpoint: 'POST /admin/billers',
      idempotencyKey,
      payloadHash: createHash('sha256').update(JSON.stringify(request)).digest('hex'),
      startedAt,
      retentionUntil: this.retention(startedAt),
    };
  }

  /** Compliance retention is a date, never a TTL. */
  private retention(from: Date): Date {
    const until = new Date(from);
    until.setFullYear(until.getFullYear() + RETENTION_YEARS);
    return until;
  }

  private notFound(): NotFoundException {
    return new NotFoundException({ code: 'NOT_FOUND', message: 'Biller not found.' });
  }

  private toCommand(request: CreateBillerRequestDto): CreateBillerCommand {
    return {
      code: request.code,
      name: request.name,
      protocol: request.protocol,
      adapterKey: request.adapterKey,
      timeoutMs: request.timeoutMs,
      settlementCycle: request.settlementCycle,
      services: request.services.map((service) => ({
        code: service.code,
        name: service.name,
        enabled: service.enabled,
        fields: service.fields.map((field) => ({
          fieldName: field.fieldName,
          dataType: field.dataType,
          required: field.required,
          validationRegex: field.validationRegex ?? null,
          displayOrder: field.displayOrder,
        })),
      })),
    };
  }
}
