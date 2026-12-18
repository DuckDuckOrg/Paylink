import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { LimitRule, VerificationTier } from '@prisma/client';
import { FilterResult, PaymentFraudContext } from './domain/fraud-check';
import { FraudFilter } from './fraud-filter.service';
import { DailyAllowanceRepository } from './repositories/daily-allowance.repository';
import { LimitRuleRepository } from './repositories/limit-rule.repository';

const CAIRO = 'Africa/Cairo';
const SYSTEM_STAFF_ID = '00000000-0000-4000-8000-000000000000';

const DEFAULT_RULES: Record<
  VerificationTier,
  { min: string; max: string; singleCap: string; daily: string }
> = {
  BASIC: { min: '5.00', max: '10000.00', singleCap: '5000.00', daily: '5000.00' },
  VERIFIED: { min: '5.00', max: '10000.00', singleCap: '10000.00', daily: '30000.00' },
};

type MoneyInput = { toString(): string; toFixed?: (n: number) => string } | string;

const moneyStr = (value: MoneyInput): string => {
  if (typeof value === 'string') {
    return Money.from(value).amount;
  }
  return Money.from(typeof value.toFixed === 'function' ? value.toFixed(2) : value.toString())
    .amount;
};

const toMinor = (value: MoneyInput): bigint => BigInt(moneyStr(value).replace('.', ''));

export function cairoBusinessDateString(instant: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export interface LimitCheckInput {
  customerId: string;
  verificationTier: VerificationTier;
  amountEgp: string;
  totalEgp: string;
  paymentRef: string;
  occurredAt?: Date;
}

export interface LimitCheckDecision {
  allowed: boolean;
  code?: 'PAYMENT_LIMIT_EXCEEDED';
  reason?: string;
  businessDate: string;
  limitRuleId?: string;
}

@Injectable()
export class AmountTierLimitFilter extends FraudFilter {
  constructor(
    private readonly limits: LimitRuleRepository,
    private readonly allowances: DailyAllowanceRepository,
  ) {
    super();
  }

  order(): number {
    return 20;
  }

  async apply(context: PaymentFraudContext): Promise<FilterResult> {
    const decision = await this.reserveAndCheck({
      customerId: context.customerId,
      verificationTier: context.verificationTier,
      amountEgp: context.amountEgp,
      totalEgp: context.totalEgp,
      paymentRef: context.paymentRef,
      occurredAt: context.occurredAt,
    });
    return decision.allowed
      ? { allowed: true }
      : { allowed: false, code: decision.code, reason: decision.reason };
  }

  async reserveAndCheck(input: LimitCheckInput): Promise<LimitCheckDecision> {
    const now = input.occurredAt ?? new Date();
    const businessDate = cairoBusinessDateString(now);
    const rule = await this.resolveRule(input.verificationTier, now);

    const amountMinor = toMinor(input.amountEgp);
    const totalMinor = toMinor(input.totalEgp);
    const minStr = moneyStr(rule.minPaymentEgp);
    const maxStr = moneyStr(rule.maxPaymentEgp);
    const singleCapStr = moneyStr(rule.singlePaymentCapEgp);
    const dailyStr = moneyStr(rule.dailyAllowanceEgp);

    if (amountMinor < toMinor(minStr)) {
      return {
        allowed: false,
        code: 'PAYMENT_LIMIT_EXCEEDED',
        reason: `Bill amount is below minimum ${minStr} EGP.`,
        businessDate,
      };
    }
    if (amountMinor > toMinor(maxStr)) {
      return {
        allowed: false,
        code: 'PAYMENT_LIMIT_EXCEEDED',
        reason: `Bill amount exceeds maximum ${maxStr} EGP.`,
        businessDate,
      };
    }
    if (totalMinor > toMinor(singleCapStr)) {
      return {
        allowed: false,
        code: 'PAYMENT_LIMIT_EXCEEDED',
        reason: `Payment total exceeds single-payment cap ${singleCapStr} EGP.`,
        businessDate,
      };
    }

    const reserved = await this.allowances.reserve({
      customerId: input.customerId,
      businessDate: new Date(`${businessDate}T00:00:00.000Z`),
      limitRuleId: rule.limitRuleId,
      limitEgp: dailyStr,
      amountEgp: moneyStr(input.totalEgp),
      paymentRef: input.paymentRef,
    });

    if (!reserved) {
      return {
        allowed: false,
        code: 'PAYMENT_LIMIT_EXCEEDED',
        reason: `Daily allowance of ${dailyStr} EGP would be exceeded.`,
        businessDate,
      };
    }

    return {
      allowed: true,
      businessDate,
      limitRuleId: rule.limitRuleId,
    };
  }

  async release(input: {
    customerId: string;
    businessDate: string;
    totalEgp: string;
  }): Promise<void> {
    await this.allowances.release(
      input.customerId,
      new Date(`${input.businessDate}T00:00:00.000Z`),
      moneyStr(input.totalEgp),
    );
  }

  private async resolveRule(tier: VerificationTier, now: Date): Promise<LimitRule> {
    const existing = await this.limits.findEffective(tier, now);
    if (existing) {
      return existing;
    }

    const defaults = DEFAULT_RULES[tier];
    const maxVersion = await this.limits.findMaxVersion(tier);
    try {
      return await this.limits.create({
        verificationTier: tier,
        version: maxVersion + 1,
        minPaymentEgp: defaults.min,
        maxPaymentEgp: defaults.max,
        singlePaymentCapEgp: defaults.singleCap,
        dailyAllowanceEgp: defaults.daily,
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        effectiveTo: null,
        createdByStaffId: SYSTEM_STAFF_ID,
      });
    } catch {
      const retry = await this.limits.findEffective(tier, now);
      if (retry) {
        return retry;
      }
      throw new Error(`Unable to resolve limit rule for tier ${tier}`);
    }
  }
}
