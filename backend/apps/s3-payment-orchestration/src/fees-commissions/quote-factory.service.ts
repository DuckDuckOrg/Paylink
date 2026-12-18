import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { FeeCalculator, type FeeRuleForCalculation } from './fee-calculator.service';
import type { PromotionInput } from './promotion-policy.service';

export const QUOTE_TTL_MS = 5 * 60 * 1000;

export interface BuildQuoteInput {
  customerId: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  rule: FeeRuleForCalculation;
  promotion?: PromotionInput | null;
  fields: Array<{ fieldName: string; value: string }>;
  now?: Date;
}

export interface QuoteDraft {
  customerId: string;
  billerServiceId: string;
  feeRuleId: string;
  feeRuleVersion: number;
  promotionId: string | null;
  amountEgp: string;
  feeEgp: string;
  totalEgp: string;
  currency: 'EGP';
  payloadHash: string;
  expiresAt: Date;
}

export interface QuoteView {
  quoteId: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  feeEgp: string;
  totalEgp: string;
  currency: 'EGP';
  feeRuleVersion: number;
  promotionId: string | null;
  createdAt: string;
  expiresAt: string;
}

@Injectable()
export class QuoteFactory {
  constructor(private readonly calculator: FeeCalculator) {}

  build(input: BuildQuoteInput): QuoteDraft {
    const now = input.now ?? new Date();
    const calculated = this.calculator.calculate({
      amountEgp: input.amountEgp,
      rule: input.rule,
      promotion: input.promotion,
      now,
    });
    const canonical = JSON.stringify({
      billerId: input.billerId,
      serviceId: input.serviceId,
      amountEgp: calculated.amountEgp,
      fields: [...input.fields].sort((a, b) => a.fieldName.localeCompare(b.fieldName)),
    });
    const payloadHash = createHash('sha256').update(canonical).digest('hex');

    return {
      customerId: input.customerId,
      billerServiceId: input.serviceId,
      feeRuleId: calculated.feeRuleId,
      feeRuleVersion: calculated.feeRuleVersion,
      promotionId: calculated.promotionId,
      amountEgp: calculated.amountEgp,
      feeEgp: calculated.feeEgp,
      totalEgp: calculated.totalEgp,
      currency: 'EGP',
      payloadHash,
      expiresAt: new Date(now.getTime() + QUOTE_TTL_MS),
    };
  }

  toView(
    quote: {
      quoteId: string;
      billerServiceId: string;
      amountEgp: { toString(): string };
      feeEgp: { toString(): string };
      totalEgp: { toString(): string };
      currency: string;
      feeRuleVersion: number;
      promotionId: string | null;
      createdAt: Date;
      expiresAt: Date;
    },
    billerId: string,
  ): QuoteView {
    return {
      quoteId: quote.quoteId,
      billerId,
      serviceId: quote.billerServiceId,
      amountEgp: quote.amountEgp.toString(),
      feeEgp: quote.feeEgp.toString(),
      totalEgp: quote.totalEgp.toString(),
      currency: 'EGP',
      feeRuleVersion: quote.feeRuleVersion,
      promotionId: quote.promotionId ?? null,
      createdAt: quote.createdAt.toISOString(),
      expiresAt: quote.expiresAt.toISOString(),
    };
  }
}
