import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { IdempotencyRecord, Quote } from '@prisma/client';
import { CommissionCalculator } from './commission-calculator.service';
import { FeeCalculator } from './fee-calculator.service';
import { FeesCommissionsPort, type QuoteCommand } from './ports/fees-commissions-port.port';
import { QuoteFactory } from './quote-factory.service';
import { QuoteRepository } from './repositories/quote.repository';
import {
  FeeRuleVersioningService,
  IDEMPOTENCY_RETENTION_DAYS,
} from './fee-rule-versioning-service.service';
import { FeeRuleRepository, type FeeRulePageQuery } from './repositories/fee-rule.repository';
import { PromotionRepository, type PromotionPageQuery } from './repositories/promotion.repository';
import { decodeCursor, encodeCursor } from '../common/keyset-cursor';
import { toFeeRuleView, type FeeRulePage, type FeeRuleView } from './domain/fee-rule-view';
import { toPromotionView, type PromotionPage, type PromotionView } from './domain/promotion-view';
import {
  hashPromotionPayload,
  mergePromotion,
  validatePromotionWindow,
} from './domain/promotion-validation';
import { ActorContextPort, type ActorContext } from '../payments/ports/actor-context.port';
import { AuditPort } from '../payments/ports/audit-port.port';
import { IdempotencyStore } from '../payments/idempotency-store.service';
import type { IdempotencyResponse } from '../payments/domain/idempotency-response';
import { PaymentUnitOfWork } from '../payments/unit-of-work.port';
import type {
  CreateFeeRuleRequestDto,
  CreatePromotionRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
} from './dto/fees-commissions.dto';

export const PROMOTION_CREATE_ENDPOINT = 'POST /admin/promotions';
const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);

@Injectable()
export class FeesCommissionsService extends FeesCommissionsPort {
  constructor(
    protected readonly repository: QuoteRepository,
    private readonly fees: FeeCalculator,
    private readonly quotes: QuoteFactory,
    private readonly commissions: CommissionCalculator,
    private readonly rules: FeeRuleRepository,
    private readonly promotions: PromotionRepository,
    private readonly versions: FeeRuleVersioningService,
    private readonly actors: ActorContextPort,
    private readonly audit: AuditPort,
    private readonly idempotency: IdempotencyStore,
    private readonly unitOfWork: PaymentUnitOfWork,
  ) {
    super();
  }

  async quote(command: QuoteCommand): Promise<Quote> {
    const calculation = await this.fees.calculate(command.billerId, command.amount, command.at);
    return this.repository.create(
      this.quotes.create({
        customerId: command.customerId,
        billerServiceId: command.billerServiceId,
        amount: command.amount,
        fee: calculation.fee,
        rule: calculation.effectiveRule,
        promotionId: calculation.promotionId,
        payloadHash: command.payloadHash,
        now: command.at,
      }),
    );
  }

  async calculateCommission(fee: Money, agentId: string): Promise<Money> {
    return this.commissions.calculate(fee, agentId);
  }

  async listFeeRules(query: FeeRulesQueryDto): Promise<FeeRulePage> {
    this.requireAdminOrAuditor(await this.actors.current());
    const limit = query.limit ?? 25;
    const after = query.cursor ? this.decodeFeeRuleCursor(query.cursor) : undefined;
    const pageQuery: FeeRulePageQuery = {
      billerId: query.billerId,
      effectiveAt: query.effectiveAt ? new Date(query.effectiveAt) : undefined,
      after,
      take: limit + 1,
    };
    const rows = await this.rules.findPage(pageQuery);

    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items: items.map(toFeeRuleView),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor('fee-rules.list', {
              at: last.effectiveFrom,
              id: last.feeRuleId,
              rank: last.version,
            })
          : null,
    };
  }

  async createFeeRule(
    request: CreateFeeRuleRequestDto,
    idempotencyKey?: string,
  ): Promise<FeeRuleView> {
    const actor = await this.actors.current();
    return this.versions.createVersion(request, actor, idempotencyKey);
  }

  async listPromotions(query: PromotionsQueryDto): Promise<PromotionPage> {
    this.requireAdminOrAuditor(await this.actors.current());
    const limit = query.limit ?? 25;
    const after = query.cursor ? this.decodePromotionCursor(query.cursor) : undefined;
    const pageQuery: PromotionPageQuery = {
      billerId: query.billerId,
      status: query.status,
      after,
      take: limit + 1,
    };
    const rows = await this.promotions.findPage(pageQuery);

    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items: items.map(toPromotionView),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor('promotions.list', {
              at: last.startsAt,
              id: last.promotionId,
            })
          : null,
    };
  }

  async createPromotion(
    request: CreatePromotionRequestDto,
    idempotencyKey?: string,
  ): Promise<PromotionView> {
    const actor = await this.requireAdmin();
    const startsAt = new Date(request.startsAt);
    const endsAt = new Date(request.endsAt);
    validatePromotionWindow(startsAt, endsAt);

    const now = new Date();
    let claim: IdempotencyRecord | undefined;
    if (idempotencyKey) {
      const decision = await this.idempotency.claim({
        actorType: actor.actorType,
        actorId: actor.actorId,
        endpoint: PROMOTION_CREATE_ENDPOINT,
        key: idempotencyKey,
        hash: hashPromotionPayload(request),
        now,
        retentionUntil: addDays(now, IDEMPOTENCY_RETENTION_DAYS),
      });
      if (decision.kind === 'REPLAY') {
        return decision.record.responseSnapshot as unknown as PromotionView;
      }
      if (!decision.claimed) {
        throw new ConflictException({
          code: 'STATE_CONFLICT',
          message: 'An identical request is still in flight.',
        });
      }
      claim = decision.record;
    }

    return this.unitOfWork.run(async (transaction) => {
      const created = await this.promotions.create(
        {
          billerId: request.billerId,
          name: request.name,
          startsAt,
          endsAt,
          feeOverrideEgp: request.feeOverrideEgp,
          // The window already gates application, so a future window is
          // effectively scheduled; there is no scheduler in this slice.
          status: 'ACTIVE',
          createdByStaffId: actor.actorId,
        },
        transaction,
      );
      const view = toPromotionView(created);
      const occurredAt = new Date();
      await this.audit.record(
        {
          actorType: actor.actorType,
          actorId: actor.actorId,
          actorLabel: `staff:${actor.actorId}`.slice(0, 80),
          action: 'PROMOTION_CREATE',
          entityType: 'Promotion',
          entityId: created.promotionId,
          paymentRef: null,
          reason: `created ${view.name} from=${view.startsAt} to=${view.endsAt}`,
          occurredAt,
        },
        transaction,
      );
      if (claim) {
        await this.idempotency.complete(
          claim,
          { status: 201, body: view as unknown as IdempotencyResponse['body'] },
          transaction,
        );
      }
      return view;
    });
  }

  async updatePromotion(
    promotionId: string,
    request: UpdatePromotionRequestDto,
  ): Promise<PromotionView> {
    if (Object.keys(request).length === 0) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'At least one field is required.',
      });
    }
    const actor = await this.requireAdmin();

    return this.unitOfWork.run(async (transaction) => {
      const stored = await this.promotions.findById(promotionId, transaction);
      if (!stored) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Promotion not found.' });
      }
      const changes = mergePromotion(stored, request);
      const updated = await this.promotions.update(promotionId, changes, transaction);
      const view = toPromotionView(updated);
      await this.audit.record(
        {
          actorType: actor.actorType,
          actorId: actor.actorId,
          actorLabel: `staff:${actor.actorId}`.slice(0, 80),
          action: 'PROMOTION_UPDATE',
          entityType: 'Promotion',
          entityId: updated.promotionId,
          paymentRef: null,
          reason: `updated ${view.name} status=${view.status} from=${view.startsAt} to=${view.endsAt}`,
          occurredAt: new Date(),
        },
        transaction,
      );
      return view;
    });
  }

  private async requireAdmin(): Promise<ActorContext> {
    const actor = await this.actors.current();
    if (actor.actorType !== 'STAFF' || !actor.roles.includes('ADMIN')) {
      throw new ForbiddenException('Only an admin may change fee configuration.');
    }
    return actor;
  }

  private requireAdminOrAuditor(actor: ActorContext): void {
    if (
      actor.actorType !== 'STAFF' ||
      (!actor.roles.includes('ADMIN') && !actor.roles.includes('AUDITOR'))
    ) {
      throw new ForbiddenException('Only an admin or auditor may read fee configuration.');
    }
  }

  private decodeFeeRuleCursor(cursor: string) {
    const position = decodeCursor('fee-rules.list', cursor);
    if (position.rank === undefined) {
      throw new BadRequestException('cursor is invalid');
    }
    return {
      effectiveFrom: position.at,
      version: position.rank,
      feeRuleId: position.id,
    };
  }

  private decodePromotionCursor(cursor: string) {
    const position = decodeCursor('promotions.list', cursor);
    return { startsAt: position.at, promotionId: position.id };
  }
}
