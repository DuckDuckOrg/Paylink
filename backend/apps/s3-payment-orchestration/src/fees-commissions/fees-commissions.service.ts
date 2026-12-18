import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { TransactionRetryExhaustedError } from '@paylink/platform';
import { createHash } from 'node:crypto';
import type { ActorType, FeeFormulaType, PromotionStatus } from '@prisma/client';
import { isUUID } from 'class-validator';
import type {
  CreateFeeRuleRequestDto,
  CreatePromotionRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
} from './dto/fees-commissions.dto';
import {
  decodeFeeRuleCursor,
  decodePromotionCursor,
  encodeFeeRuleCursor,
  encodePromotionCursor,
} from './domain/opaque-cursor';
import { toFeeRuleView, type FeeRuleView } from './entities/fee-rule.entity';
import { toPromotionView, type PromotionView } from './entities/promotion.entity';
import { FeeRuleVersioningService } from './fee-rule-versioning-service.service';
import { BillerExistsPort } from './ports/biller-exists.port';
import { UnitOfWork } from './ports/unit-of-work.port';
import {
  AuditRecordRepository,
  type AuditEntryCommand,
} from './repositories/audit-record.repository';
import { FeeRuleRepository, FeeRuleVersionConflictError } from './repositories/fee-rule.repository';
import {
  FEE_RULE_CREATE_ENDPOINT,
  FeeIdempotencyRepository,
  PROMOTION_CREATE_ENDPOINT,
  type IdempotencyRecordState,
} from './repositories/idempotency-record.repository';
import { PromotionRepository, type PromotionUpdateData } from './repositories/promotion.repository';

/** Audit is retained for seven years; idempotency follows the 90-day hot window. */
export const AUDIT_RETENTION_YEARS = 7;
export const IDEMPOTENCY_RETENTION_DAYS = 90;
const VERSION_ATTEMPTS = 3;
const FORMULA_TYPES = ['FLAT', 'PERCENT_WITH_FLOOR', 'TIERED', 'ZERO'] as const;
const PROMOTION_STATUSES = ['SCHEDULED', 'ACTIVE', 'ENDED', 'DISABLED'] as const;

/** Gateway-derived principal; S1's route policy is the only role source. */
export interface FeeAdminActor {
  actorId?: string;
  actorType?: string;
}

interface StaffPrincipal {
  actorId: string;
  actorType: ActorType;
}

interface FeeRulePage {
  items: FeeRuleView[];
  nextCursor: string | null;
}

interface PromotionPage {
  items: PromotionView[];
  nextCursor: string | null;
}

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  }
  return value;
};

const hashPayload = (request: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(canonical(request)))
    .digest('hex');

const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * 24 * 60 * 60 * 1000);

const addYears = (date: Date, years: number): Date => {
  const result = new Date(date);
  result.setFullYear(result.getFullYear() + years);
  return result;
};

@Injectable()
export class FeesCommissionsService {
  constructor(
    private readonly feeRules: FeeRuleRepository,
    private readonly promotions: PromotionRepository,
    private readonly idempotency: FeeIdempotencyRepository,
    private readonly audit: AuditRecordRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly billers: BillerExistsPort,
    @Optional() private readonly versioning?: FeeRuleVersioningService,
  ) {}

  async listFeeRules(query: FeeRulesQueryDto): Promise<FeeRulePage> {
    const limit = query.limit ?? 25;
    const after = query.cursor ? decodeFeeRuleCursor(query.cursor) : undefined;
    const rows = await this.feeRules.findPage({
      billerId: query.billerId,
      effectiveAt: query.effectiveAt ? new Date(query.effectiveAt) : undefined,
      after,
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const nextCursor =
      rows.length > limit && last
        ? encodeFeeRuleCursor({
            effectiveFrom: last.effectiveFrom,
            version: last.version,
            feeRuleId: last.feeRuleId,
          })
        : null;
    return { items: page.map(toFeeRuleView), nextCursor };
  }

  async createFeeRule(
    request: CreateFeeRuleRequestDto,
    actor: FeeAdminActor,
    idempotencyKey?: string,
  ): Promise<FeeRuleView> {
    const principal = this.staff(actor);
    this.validateFeeRule(request);
    await this.requireBiller(request.billerId);

    let claim: IdempotencyRecordState | undefined;
    if (idempotencyKey) {
      const claimed = await this.claim(
        principal,
        FEE_RULE_CREATE_ENDPOINT,
        idempotencyKey,
        request,
      );
      if (this.isCompletedReplay(claimed)) {
        return claimed.responseSnapshot as FeeRuleView;
      }
      claim = claimed;
    }
    return this.writeFeeRule(request, principal, claim);
  }

  async listPromotions(query: PromotionsQueryDto): Promise<PromotionPage> {
    const limit = query.limit ?? 25;
    const after = query.cursor ? decodePromotionCursor(query.cursor) : undefined;
    const rows = await this.promotions.findPage({
      billerId: query.billerId,
      status: query.status as PromotionStatus | undefined,
      after,
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const nextCursor =
      rows.length > limit && last
        ? encodePromotionCursor({ startsAt: last.startsAt, promotionId: last.promotionId })
        : null;
    return { items: page.map(toPromotionView), nextCursor };
  }

  async createPromotion(
    request: CreatePromotionRequestDto,
    actor: FeeAdminActor,
    idempotencyKey?: string,
  ): Promise<PromotionView> {
    const principal = this.staff(actor);
    const startsAt = new Date(request.startsAt);
    const endsAt = new Date(request.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || startsAt >= endsAt) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Invalid promotion window.',
      });
    }
    await this.requireBiller(request.billerId);

    let claim: IdempotencyRecordState | undefined;
    if (idempotencyKey) {
      const claimed = await this.claim(
        principal,
        PROMOTION_CREATE_ENDPOINT,
        idempotencyKey,
        request,
      );
      if (this.isCompletedReplay(claimed)) {
        return claimed.responseSnapshot as PromotionView;
      }
      claim = claimed;
    }
    const now = new Date();
    const status = this.promotionStatus(startsAt, endsAt, now);
    const data = {
      billerId: request.billerId,
      name: request.name,
      startsAt,
      endsAt,
      feeOverrideEgp: request.feeOverrideEgp,
      status,
      createdByStaffId: principal.actorId,
    };

    return this.unitOfWork.run(async (transaction) => {
      const created = await this.promotions.create(data, transaction);
      const view = toPromotionView(created);
      const occurredAt = new Date();
      await this.audit.append(
        this.auditEntry(
          principal,
          'PROMOTION_CREATE',
          'Promotion',
          created.promotionId,
          `${status} ${view.startsAt}..${view.endsAt}`,
          occurredAt,
        ),
        transaction,
      );
      if (claim) {
        await this.complete(claim, view, 201, occurredAt, transaction);
      }
      return view;
    });
  }

  async updatePromotion(
    promotionId: string,
    request: UpdatePromotionRequestDto,
    actor: FeeAdminActor,
  ): Promise<PromotionView> {
    const principal = this.staff(actor);
    if (Object.keys(request).length === 0) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'At least one promotion field is required.',
      });
    }
    if (request.startsAt === null || request.endsAt === null || request.feeOverrideEgp === null) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Promotion window and fee override cannot be null.',
      });
    }

    const data: PromotionUpdateData = {};
    if (request.status !== undefined) {
      if (!PROMOTION_STATUSES.includes(request.status as (typeof PROMOTION_STATUSES)[number])) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Invalid promotion status.',
        });
      }
      data.status = request.status as PromotionStatus;
    }
    if (request.startsAt !== undefined) {
      const startsAt = new Date(request.startsAt);
      if (Number.isNaN(startsAt.getTime())) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Invalid startsAt.' });
      }
      data.startsAt = startsAt;
    }
    if (request.endsAt !== undefined) {
      const endsAt = new Date(request.endsAt);
      if (Number.isNaN(endsAt.getTime())) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Invalid endsAt.' });
      }
      data.endsAt = endsAt;
    }
    if (request.feeOverrideEgp !== undefined) {
      data.feeOverrideEgp = request.feeOverrideEgp;
    }

    return this.unitOfWork.run(async (transaction) => {
      const existing = await this.promotions.findById(promotionId, transaction);
      if (!existing) {
        throw this.notFound('Promotion not found.');
      }
      const startsAt = data.startsAt ?? existing.startsAt;
      const endsAt = data.endsAt ?? existing.endsAt;
      if (startsAt >= endsAt) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Invalid promotion window.',
        });
      }
      const now = new Date();
      if (data.status === 'ACTIVE' && (now < startsAt || now > endsAt)) {
        throw new ConflictException({
          message: 'A promotion can be ACTIVE only inside its window.',
          code: 'STATE_CONFLICT',
        });
      }
      const updated = await this.promotions.update(promotionId, data, transaction);
      const occurredAt = new Date();
      await this.audit.append(
        this.auditEntry(
          principal,
          'PROMOTION_UPDATE',
          'Promotion',
          promotionId,
          Object.keys(data).join(','),
          occurredAt,
        ),
        transaction,
      );
      return toPromotionView(updated);
    });
  }

  private async writeFeeRule(
    request: CreateFeeRuleRequestDto,
    principal: StaffPrincipal,
    claim?: IdempotencyRecordState,
  ): Promise<FeeRuleView> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.unitOfWork.run(async (transaction) => {
          const maxVersion = await this.feeRules.findMaxVersion(request.billerId, transaction);
          const version = this.versioning
            ? this.versioning.nextVersion(maxVersion)
            : maxVersion + 1;
          const created = await this.feeRules.create(
            {
              billerId: request.billerId,
              version,
              formulaType: request.formulaType as FeeFormulaType,
              flatAmountEgp: request.flatAmountEgp ?? null,
              rateBps: request.rateBps ?? null,
              minFeeEgp: request.minFeeEgp ?? null,
              maxFeeEgp: request.maxFeeEgp ?? null,
              tierThresholdEgp: request.tierThresholdEgp ?? null,
              effectiveFrom: new Date(request.effectiveFrom),
              effectiveTo: request.effectiveTo ? new Date(request.effectiveTo) : null,
              createdByStaffId: principal.actorId,
            },
            transaction,
          );
          const view = toFeeRuleView(created);
          const occurredAt = new Date();
          await this.audit.append(
            this.auditEntry(
              principal,
              'FEE_RULE_CREATE',
              'FeeRule',
              created.feeRuleId,
              `v${created.version} ${created.formulaType} from=${view.effectiveFrom} to=${view.effectiveTo ?? 'open'}`,
              occurredAt,
            ),
            transaction,
          );
          if (claim) {
            await this.complete(claim, view, 201, occurredAt, transaction);
          }
          return view;
        });
      } catch (error) {
        const retryable =
          error instanceof FeeRuleVersionConflictError ||
          error instanceof TransactionRetryExhaustedError;
        if (retryable && attempt < VERSION_ATTEMPTS) {
          continue;
        }
        if (retryable) {
          throw new ConflictException({
            message: 'Fee rule version could not be assigned; retry.',
            code: 'STATE_CONFLICT',
          });
        }
        throw error;
      }
    }
  }

  private async claim(
    principal: StaffPrincipal,
    endpoint: string,
    idempotencyKey: string,
    request: unknown,
  ): Promise<IdempotencyRecordState> {
    const startedAt = new Date();
    const result = await this.idempotency.claim({
      actorType: principal.actorType,
      actorId: principal.actorId,
      endpoint,
      idempotencyKey,
      payloadHash: hashPayload(request),
      startedAt,
      retentionUntil: addDays(startedAt, IDEMPOTENCY_RETENTION_DAYS),
    });
    if (!result.claimed) {
      if (!result.payloadHashMatches) {
        throw new ConflictException({
          message: 'Idempotency key was reused with a different payload.',
          code: 'IDEMPOTENCY_KEY_REUSED',
        });
      }
      if (result.record.status === 'COMPLETED' && result.record.responseSnapshot) {
        return result.record;
      }
      throw new ConflictException({
        message: 'An identical request is still in flight.',
        code: 'STATE_CONFLICT',
      });
    }
    return result.record;
  }

  /** A completed claim with a stored snapshot replays the original response. */
  private isCompletedReplay(claim: IdempotencyRecordState): boolean {
    return claim.status === 'COMPLETED' && Boolean(claim.responseSnapshot);
  }

  private async complete(
    claim: IdempotencyRecordState,
    response: unknown,
    responseStatus: number,
    completedAt: Date,
    transaction: Parameters<Parameters<UnitOfWork['run']>[0]>[0],
  ): Promise<void> {
    await this.idempotency.complete(
      { ...claim, status: 'COMPLETED', responseStatus, responseSnapshot: response, completedAt },
      transaction,
    );
  }

  private validateFeeRule(request: CreateFeeRuleRequestDto): void {
    const invalid = (message: string): never => {
      throw new UnprocessableEntityException({
        code: 'UNPROCESSABLE_ENTITY',
        message,
      });
    };
    if (!FORMULA_TYPES.includes(request.formulaType as (typeof FORMULA_TYPES)[number])) {
      invalid('Unknown fee formula type.');
    }
    if (request.formulaType === 'FLAT' && !request.flatAmountEgp) {
      invalid('FLAT rules require flatAmountEgp.');
    }
    if (
      request.formulaType === 'PERCENT_WITH_FLOOR' &&
      (request.rateBps === undefined || request.rateBps === null || !request.minFeeEgp)
    ) {
      invalid('PERCENT_WITH_FLOOR rules require rateBps and minFeeEgp.');
    }
    if (
      request.formulaType === 'TIERED' &&
      (!request.tierThresholdEgp || !request.flatAmountEgp || !request.maxFeeEgp)
    ) {
      invalid('TIERED rules require tierThresholdEgp, flatAmountEgp and maxFeeEgp.');
    }
    const from = new Date(request.effectiveFrom);
    const to = request.effectiveTo ? new Date(request.effectiveTo) : undefined;
    if (Number.isNaN(from.getTime()) || (to && (Number.isNaN(to.getTime()) || to <= from))) {
      invalid('Invalid effective window.');
    }
  }

  private promotionStatus(startsAt: Date, endsAt: Date, now: Date): PromotionStatus {
    if (now < startsAt) {
      return 'SCHEDULED';
    }
    return now > endsAt ? 'ENDED' : 'ACTIVE';
  }

  private staff(actor: FeeAdminActor): StaffPrincipal {
    if (!actor.actorId || !isUUID(actor.actorId) || actor.actorType !== 'STAFF') {
      throw new ForbiddenException('Only staff may change fee and promotion configuration.');
    }
    return { actorId: actor.actorId, actorType: 'STAFF' };
  }

  private async requireBiller(billerId: string): Promise<void> {
    if (!(await this.billers.exists(billerId))) {
      throw this.notFound('Biller not found.');
    }
  }

  private notFound(message: string): NotFoundException {
    return new NotFoundException({ code: 'NOT_FOUND', message });
  }

  private auditEntry(
    principal: StaffPrincipal,
    action: string,
    entityType: string,
    entityId: string,
    reason: string,
    occurredAt: Date,
  ): AuditEntryCommand {
    return {
      actorType: principal.actorType,
      actorId: principal.actorId,
      actorLabel: `staff:${principal.actorId}`.slice(0, 80),
      action,
      entityType,
      entityId,
      reason,
      occurredAt,
      retentionUntil: addYears(occurredAt, AUDIT_RETENTION_YEARS),
    };
  }
}
