import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { TransactionRetryExhaustedError } from '@paylink/platform';
import type { IdempotencyRecord } from '@prisma/client';
import type { CreateFeeRuleRequestDto } from './dto/fees-commissions.dto';
import { hashFeeRulePayload, validateFeeRule } from './domain/fee-rule-validation';
import { toFeeRuleView, type FeeRuleView } from './domain/fee-rule-view';
import { AuditPort } from '../payments/ports/audit-port.port';
import type { ActorContext } from '../payments/ports/actor-context.port';
import { IdempotencyStore } from '../payments/idempotency-store.service';
import type { IdempotencyResponse } from '../payments/domain/idempotency-response';
import { PaymentUnitOfWork } from '../payments/unit-of-work.port';
import { FeeRuleRepository, FeeRuleVersionConflictError } from './repositories/fee-rule.repository';

export const FEE_RULE_CREATE_ENDPOINT = 'POST /admin/fee-rules';
/** Idempotency records follow the 90-day hot window, not the audit period. */
export const IDEMPOTENCY_RETENTION_DAYS = 90;
const VERSION_ATTEMPTS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);

@Injectable()
export class FeeRuleVersioningService {
  constructor(
    private readonly rules: FeeRuleRepository,
    private readonly audit: AuditPort,
    private readonly idempotency: IdempotencyStore,
    private readonly unitOfWork: PaymentUnitOfWork,
  ) {}

  /**
   * Assigns the next version per biller inside one local transaction. The
   * unique `(billerId, version)` is the concurrency gate; a conflict retries
   * with a freshly read maximum, and overlap is resolved by highest version.
   */
  async createVersion(
    request: CreateFeeRuleRequestDto,
    actor: ActorContext,
    idempotencyKey?: string,
  ): Promise<FeeRuleView> {
    if (actor.actorType !== 'STAFF' || !actor.roles.includes('ADMIN')) {
      throw new ForbiddenException('Only an admin may create fee rules.');
    }
    validateFeeRule(request);

    const now = new Date();
    let claim: IdempotencyRecord | undefined;

    if (idempotencyKey) {
      const decision = await this.idempotency.claim({
        actorType: actor.actorType,
        actorId: actor.actorId,
        endpoint: FEE_RULE_CREATE_ENDPOINT,
        key: idempotencyKey,
        hash: hashFeeRulePayload(request),
        now,
        retentionUntil: addDays(now, IDEMPOTENCY_RETENTION_DAYS),
      });

      if (decision.kind === 'REPLAY') {
        return decision.record.responseSnapshot as unknown as FeeRuleView;
      }
      if (!decision.claimed) {
        throw new ConflictException({
          code: 'STATE_CONFLICT',
          message: 'An identical request is still in flight.',
        });
      }
      claim = decision.record;
    }

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.unitOfWork.run(async (transaction) => {
          const version = (await this.rules.findMaxVersion(request.billerId, transaction)) + 1;
          const created = await this.rules.create(
            {
              billerId: request.billerId,
              version,
              formulaType: request.formulaType,
              flatAmountEgp: request.flatAmountEgp ?? null,
              rateBps: request.rateBps ?? null,
              minFeeEgp: request.minFeeEgp ?? null,
              maxFeeEgp: request.maxFeeEgp ?? null,
              tierThresholdEgp: request.tierThresholdEgp ?? null,
              effectiveFrom: new Date(request.effectiveFrom),
              effectiveTo: request.effectiveTo ? new Date(request.effectiveTo) : null,
              createdByStaffId: actor.actorId,
            },
            transaction,
          );
          const view = toFeeRuleView(created);
          const occurredAt = new Date();

          await this.audit.record(
            {
              actorType: actor.actorType,
              actorId: actor.actorId,
              actorLabel: `staff:${actor.actorId}`.slice(0, 80),
              action: 'FEE_RULE_CREATE',
              entityType: 'FeeRule',
              entityId: created.feeRuleId,
              paymentRef: null,
              reason: `v${created.version} ${created.formulaType} from=${view.effectiveFrom} to=${view.effectiveTo ?? 'open'}`,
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
      } catch (error) {
        const retryable =
          error instanceof FeeRuleVersionConflictError ||
          error instanceof TransactionRetryExhaustedError;
        if (retryable && attempt < VERSION_ATTEMPTS) {
          continue;
        }
        if (retryable) {
          throw new ConflictException({
            code: 'STATE_CONFLICT',
            message: 'Fee rule version could not be assigned; retry.',
          });
        }
        // A burned key stays IN_FLIGHT: a timeout can hide a committed effect.
        throw error;
      }
    }
  }
}
