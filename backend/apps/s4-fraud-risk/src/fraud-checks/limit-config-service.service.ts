import { ConflictException, Injectable } from '@nestjs/common';
import { TransactionRetryExhaustedError } from '@paylink/platform';
import { createHash } from 'node:crypto';
import type { VerificationTier } from '@prisma/client';
import type { LimitRule } from '@prisma/client';
import type { CreateLimitRuleRequestDto, LimitRulesQueryDto } from './dto/limit-rules.dto';
import { decodeLimitRuleCursor, encodeLimitRuleCursor } from './domain/limit-rule-cursor';
import {
  toLimitRuleView,
  type LimitRulePage,
  type LimitRuleView,
} from './entities/limit-rule.entity';
import type { ActorContext } from './ports/actor-context.port';
import { UnitOfWork } from './ports/unit-of-work.port';
import { AuditRecordRepository } from './repositories/audit-record.repository';
import {
  IDEMPOTENCY_ENDPOINT,
  IdempotencyRecordRepository,
  type IdempotencyRecordState,
} from './repositories/idempotency-record.repository';
import {
  LimitRuleRepository,
  LimitRuleVersionConflictError,
} from './repositories/limit-rule.repository';

/** Audit is retained for seven years (FR-25, AGENTS.md data lifecycle). */
export const AUDIT_RETENTION_YEARS = 7;
/** Idempotency records follow the 90-day hot window, not the audit period. */
export const IDEMPOTENCY_RETENTION_DAYS = 90;
const VERSION_ATTEMPTS = 3;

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

/** SHA-256 over a canonical JSON body; binds an idempotency key to its payload. */
export function hashLimitRulePayload(request: CreateLimitRuleRequestDto): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(request)))
    .digest('hex');
}

const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * 24 * 60 * 60 * 1000);

const addYears = (date: Date, years: number): Date => {
  const result = new Date(date);
  result.setFullYear(result.getFullYear() + years);
  return result;
};

@Injectable()
export class LimitConfigService {
  constructor(
    private readonly limits: LimitRuleRepository,
    private readonly audit: AuditRecordRepository,
    private readonly idempotency: IdempotencyRecordRepository,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  /**
   * Always reads the database: there is no in-memory or Redis copy of the
   * rules, so a new version applies to the next check without a restart.
   */
  getEffective(tier: VerificationTier, date: Date): Promise<LimitRule | null> {
    return this.limits.findEffective(tier, date);
  }

  async list(query: LimitRulesQueryDto): Promise<LimitRulePage> {
    const limit = query.limit ?? 25;
    const after = query.cursor ? decodeLimitRuleCursor(query.cursor) : undefined;
    const rows = await this.limits.findPage({
      verificationTier: query.verificationTier,
      effectiveAt: query.effectiveAt ? new Date(query.effectiveAt) : undefined,
      after,
      take: limit + 1,
    });

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const nextCursor =
      rows.length > limit && last
        ? encodeLimitRuleCursor({
            effectiveFrom: last.effectiveFrom,
            version: last.version,
            limitRuleId: last.limitRuleId,
          })
        : null;

    return { items: page.map(toLimitRuleView), nextCursor };
  }

  async createVersion(
    request: CreateLimitRuleRequestDto,
    actor: ActorContext,
    idempotencyKey?: string,
  ): Promise<LimitRuleView> {
    const now = new Date();
    const payloadHash = hashLimitRulePayload(request);
    let claim: IdempotencyRecordState | undefined;

    if (idempotencyKey) {
      // Claim commits on its own before the work; completion joins the effect.
      const claimed = await this.idempotency.claim({
        actorType: actor.actorType,
        actorId: actor.actorId,
        endpoint: IDEMPOTENCY_ENDPOINT,
        idempotencyKey,
        payloadHash,
        startedAt: now,
        retentionUntil: addDays(now, IDEMPOTENCY_RETENTION_DAYS),
      });

      if (!claimed.claimed) {
        if (!claimed.payloadHashMatches) {
          throw new ConflictException({
            message: 'Idempotency key was reused with a different payload.',
            code: 'IDEMPOTENCY_KEY_REUSED',
          });
        }
        if (claimed.record.status === 'COMPLETED' && claimed.record.responseSnapshot) {
          return claimed.record.responseSnapshot as LimitRuleView;
        }
        throw new ConflictException({
          message: 'An identical request is still in flight.',
          code: 'STATE_CONFLICT',
        });
      }
      claim = claimed.record;
    }

    return this.writeVersion(request, actor, claim);
  }

  private async writeVersion(
    request: CreateLimitRuleRequestDto,
    actor: ActorContext,
    claim?: IdempotencyRecordState,
  ): Promise<LimitRuleView> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.unitOfWork.run(async (transaction) => {
          const version =
            (await this.limits.findMaxVersion(request.verificationTier, transaction)) + 1;
          const created = await this.limits.create(
            {
              verificationTier: request.verificationTier,
              version,
              minPaymentEgp: request.minPaymentEgp,
              maxPaymentEgp: request.maxPaymentEgp,
              singlePaymentCapEgp: request.singlePaymentCapEgp,
              dailyAllowanceEgp: request.dailyAllowanceEgp,
              effectiveFrom: new Date(request.effectiveFrom),
              effectiveTo: request.effectiveTo ? new Date(request.effectiveTo) : null,
              createdByStaffId: actor.actorId,
            },
            transaction,
          );
          const view = toLimitRuleView(created);
          const occurredAt = new Date();

          await this.audit.append(
            {
              actorType: actor.actorType,
              actorId: actor.actorId,
              actorLabel: `staff:${actor.actorId}`.slice(0, 80),
              action: 'LIMIT_RULE_CREATE',
              entityType: 'LimitRule',
              entityId: created.limitRuleId,
              paymentRef: null,
              reason: `v${created.version} ${created.verificationTier} from=${view.effectiveFrom} to=${view.effectiveTo ?? 'open'}`,
              occurredAt,
              retentionUntil: addYears(occurredAt, AUDIT_RETENTION_YEARS),
            },
            transaction,
          );

          if (claim) {
            await this.idempotency.complete(
              {
                ...claim,
                status: 'COMPLETED',
                responseStatus: 201,
                responseSnapshot: view,
                completedAt: occurredAt,
              },
              transaction,
            );
          }

          return view;
        });
      } catch (error) {
        const retryable =
          error instanceof LimitRuleVersionConflictError ||
          error instanceof TransactionRetryExhaustedError;
        if (retryable && attempt < VERSION_ATTEMPTS) {
          continue;
        }
        if (retryable) {
          throw new ConflictException({
            message: 'Limit rule version could not be assigned; retry.',
            code: 'STATE_CONFLICT',
          });
        }
        // The idempotency claim, if any, intentionally stays IN_FLIGHT: a
        // timeout can hide a committed effect, so the key is burned rather
        // than released (SPEC S4-FRAUD-02).
        throw error;
      }
    }
  }
}
