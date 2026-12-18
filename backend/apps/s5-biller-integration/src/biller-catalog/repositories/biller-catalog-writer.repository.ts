import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { withTransactionRetry } from '@paylink/platform';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import type {
  AuditEntryCommand,
  BillerWriteResult,
  BillerView,
  CreateBillerCommand,
  IdempotencyClaimCommand,
  UpdateBillerCommand,
} from '../domain/biller-catalog-command';

const CATALOG_INCLUDE = {
  services: {
    orderBy: { code: 'asc' },
    include: { inputFields: { orderBy: { displayOrder: 'asc' } } },
  },
} satisfies Prisma.BillerInclude;

type BillerWithCatalog = Prisma.BillerGetPayload<{ include: typeof CATALOG_INCLUDE }>;

const isKnownRequestError = (error: unknown, code: string): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

const idempotencyKeyOf = (claim: IdempotencyClaimCommand) => ({
  actorType: claim.actorType,
  actorId: claim.actorId,
  endpoint: claim.endpoint,
  idempotencyKey: claim.idempotencyKey,
});

function toBillerView(biller: BillerWithCatalog): BillerView {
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
      fields: service.inputFields.map((field) => ({
        fieldId: field.fieldId,
        fieldName: field.fieldName,
        dataType: field.dataType,
        required: field.required,
        validationRegex: field.validationRegex ?? null,
        displayOrder: field.displayOrder,
      })),
    })),
    createdAt: biller.createdAt.toISOString(),
    updatedAt: biller.updatedAt.toISOString(),
  };
}

/**
 * The only Prisma writer for catalog administration. One local transaction
 * commits the biller tree, its audit row and the idempotency completion.
 */
export abstract class BillerCatalogWriter {
  abstract create(input: {
    command: CreateBillerCommand;
    audit: AuditEntryCommand;
    idempotency?: IdempotencyClaimCommand;
  }): Promise<BillerWriteResult>;
  abstract update(input: {
    billerId: string;
    command: UpdateBillerCommand;
    audit: AuditEntryCommand;
  }): Promise<BillerView | null>;
  abstract disable(input: {
    billerId: string;
    audit: AuditEntryCommand;
  }): Promise<BillerView | null>;
}

@Injectable()
export class PrismaBillerCatalogWriter extends BillerCatalogWriter {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(input: {
    command: CreateBillerCommand;
    audit: AuditEntryCommand;
    idempotency?: IdempotencyClaimCommand;
  }): Promise<BillerWriteResult> {
    try {
      return await withTransactionRetry(() =>
        this.prisma.$transaction(async (tx) => {
          if (input.idempotency) {
            await tx.idempotencyRecord.create({
              data: { ...input.idempotency, status: 'IN_FLIGHT' },
            });
          }

          const created = await tx.biller.create({
            data: {
              billerId: randomUUID(),
              code: input.command.code,
              name: input.command.name,
              protocol: input.command.protocol,
              adapterKey: input.command.adapterKey,
              timeoutMs: input.command.timeoutMs,
              settlementCycle: input.command.settlementCycle,
              services: {
                create: input.command.services.map((service) => ({
                  code: service.code,
                  name: service.name,
                  enabled: service.enabled,
                  inputFields: {
                    create: service.fields.map((field) => ({
                      fieldName: field.fieldName,
                      dataType: field.dataType,
                      required: field.required,
                      validationRegex: field.validationRegex ?? null,
                      displayOrder: field.displayOrder,
                    })),
                  },
                })),
              },
            },
            include: CATALOG_INCLUDE,
          });
          const biller = toBillerView(created);

          await tx.auditRecord.create({
            data: { ...input.audit, entityId: biller.billerId },
          });

          if (input.idempotency) {
            await tx.idempotencyRecord.update({
              where: {
                actorType_actorId_endpoint_idempotencyKey: idempotencyKeyOf(input.idempotency),
              },
              data: {
                status: 'COMPLETED',
                responseStatus: 201,
                responseSnapshot: biller,
                completedAt: new Date(),
              },
            });
          }

          return { biller, replayed: false };
        }),
      );
    } catch (error) {
      if (!isKnownRequestError(error, 'P2002')) {
        throw error;
      }
      if (input.idempotency) {
        const existing = await this.prisma.idempotencyRecord.findUnique({
          where: {
            actorType_actorId_endpoint_idempotencyKey: idempotencyKeyOf(input.idempotency),
          },
        });
        if (existing) {
          if (existing.payloadHash !== input.idempotency.payloadHash) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_KEY_REUSED',
              message: 'The idempotency key was already used with a different payload.',
            });
          }
          if (existing.status === 'COMPLETED' && existing.responseSnapshot) {
            return {
              biller: existing.responseSnapshot as unknown as BillerView,
              replayed: true,
            };
          }
          throw new ConflictException({
            code: 'IDEMPOTENCY_IN_PROGRESS',
            message: 'The original request is still in flight.',
          });
        }
      }
      throw new ConflictException({
        code: 'DUPLICATE_RESOURCE',
        message: 'A biller, service or field with the same unique value already exists.',
      });
    }
  }

  async update(input: {
    billerId: string;
    command: UpdateBillerCommand;
    audit: AuditEntryCommand;
  }): Promise<BillerView | null> {
    try {
      return await withTransactionRetry(() =>
        this.prisma.$transaction(async (tx) => {
          const updated = await tx.biller.update({
            where: { billerId: input.billerId },
            data: {
              ...(input.command.name !== undefined ? { name: input.command.name } : {}),
              ...(input.command.enabled !== undefined ? { enabled: input.command.enabled } : {}),
              ...(input.command.timeoutMs !== undefined
                ? { timeoutMs: input.command.timeoutMs }
                : {}),
            },
            include: CATALOG_INCLUDE,
          });
          await tx.auditRecord.create({
            data: { ...input.audit, entityId: updated.billerId },
          });
          return toBillerView(updated);
        }),
      );
    } catch (error) {
      if (isKnownRequestError(error, 'P2025')) {
        return null;
      }
      throw error;
    }
  }

  async disable(input: { billerId: string; audit: AuditEntryCommand }): Promise<BillerView | null> {
    try {
      return await withTransactionRetry(() =>
        this.prisma.$transaction(async (tx) => {
          const result = await tx.biller.updateMany({
            where: { billerId: input.billerId, enabled: true },
            data: { enabled: false },
          });
          if (result.count === 0) {
            const existing = await tx.biller.findUnique({
              where: { billerId: input.billerId },
              include: CATALOG_INCLUDE,
            });
            return existing ? toBillerView(existing) : null;
          }
          const updated = await tx.biller.findUniqueOrThrow({
            where: { billerId: input.billerId },
            include: CATALOG_INCLUDE,
          });
          await tx.auditRecord.create({
            data: { ...input.audit, entityId: updated.billerId },
          });
          return toBillerView(updated);
        }),
      );
    } catch (error) {
      if (isKnownRequestError(error, 'P2025')) {
        return null;
      }
      throw error;
    }
  }
}
