import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeRule, Prisma } from '@prisma/client';

export const QUOTE_TTL_MS = 5 * 60 * 1000;

export interface QuoteFactoryInput {
  customerId: string;
  billerServiceId: string;
  amount: Money;
  fee: Money;
  rule: FeeRule;
  promotionId: string | null;
  payloadHash: string;
  now: Date;
  ttlMs?: number;
}

/** Builds the immutable quote row: amounts, locked rule version and expiry. */
@Injectable()
export class QuoteFactory {
  create(input: QuoteFactoryInput): Prisma.QuoteUncheckedCreateInput {
    const total = input.amount.add(input.fee);
    return {
      customerId: input.customerId,
      billerServiceId: input.billerServiceId,
      feeRuleId: input.rule.feeRuleId,
      feeRuleVersion: input.rule.version,
      promotionId: input.promotionId,
      amountEgp: input.amount.amount,
      feeEgp: input.fee.amount,
      totalEgp: total.amount,
      currency: 'EGP',
      payloadHash: input.payloadHash,
      createdAt: input.now,
      expiresAt: new Date(input.now.getTime() + (input.ttlMs ?? QUOTE_TTL_MS)),
    };
  }
}
