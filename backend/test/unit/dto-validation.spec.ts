import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginRequestDto } from '../../apps/s1-access-security/src/auth-rbac/dto/auth.dto';
import { TopUpNetCallbackDto } from '../../apps/s1-access-security/src/webhook-ingress/dto/webhook.dto';
import { TopUpRequestDto } from '../../apps/s2-account-ledger/src/account-ledger/dto/accounts-wallet.dto';
import {
  PaymentSearchQueryDto,
  PayRequestDto,
  RefundDecisionCommandDto,
  RefundRequestCommandDto,
} from '../../apps/s3-payment-orchestration/src/payments/dto/payments.dto';
import {
  CreateFeeRuleRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
} from '../../apps/s3-payment-orchestration/src/fees-commissions/dto/fees-commissions.dto';
import {
  CreateLimitRuleRequestDto,
  LimitRulesQueryDto,
} from '../../apps/s4-fraud-risk/src/fraud-checks/dto/limit-rules.dto';
import { CreateBillerRequestDto } from '../../apps/s5-biller-integration/src/biller-catalog/dto/billers.dto';
import { NotificationsQueryDto } from '../../apps/s6-notification/src/notifications/dto/notifications.dto';
import { DailyTotalsQueryDto } from '../../apps/s7-reconciliation/src/reconciliation/dto/reconciliation.dto';

const uuid = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';

async function errors(type: new () => object, value: object): Promise<number> {
  return (await validate(plainToInstance(type, value))).length;
}

describe('request DTO validation', () => {
  it.each([
    [
      'S1 login accepts a valid credential pair',
      LoginRequestDto,
      { username: 'agent01', password: 'password1' },
      0,
    ],
    [
      'S1 login rejects a short password',
      LoginRequestDto,
      { username: 'agent01', password: 'short' },
      1,
    ],
    [
      'S1 webhook requires a two-decimal amount',
      TopUpNetCallbackDto,
      {
        eventId: 'evt_1',
        paymentRef: 'PAY-1',
        status: 'SUCCESS',
        billerReference: 'B-1',
        amountEgp: '100.5',
        occurredAt: '2026-12-05T09:00:00.000Z',
      },
      1,
    ],
    [
      'S2 top-up rejects a malformed card suffix',
      TopUpRequestDto,
      { source: 'CARD', amountEgp: '10.00', card: { token: 'tok', last4: '123' } },
      1,
    ],
    [
      'S3 payment requires at least one biller field',
      PayRequestDto,
      { quoteId: uuid, billerFields: [] },
      1,
    ],
    [
      'S3 refund request accepts a documented reason',
      RefundRequestCommandDto,
      { reason: 'Biller confirmed the bill was already paid.' },
      0,
    ],
    ['S3 refund request rejects a short reason', RefundRequestCommandDto, { reason: 'x' }, 1],
    [
      'S3 refund request rejects an over-long reason',
      RefundRequestCommandDto,
      { reason: 'x'.repeat(501) },
      1,
    ],
    [
      'S3 refund decision accepts a documented reason',
      RefundDecisionCommandDto,
      { reason: 'Biller statement matches.' },
      0,
    ],
    ['S3 refund decision rejects a short reason', RefundDecisionCommandDto, { reason: '' }, 1],
    [
      'S4 limit rule rejects an unknown verification tier',
      CreateLimitRuleRequestDto,
      {
        verificationTier: 'GOLD',
        minPaymentEgp: '5.00',
        maxPaymentEgp: '100.00',
        singlePaymentCapEgp: '50.00',
        dailyAllowanceEgp: '500.00',
        effectiveFrom: '2026-12-05T09:00:00.000Z',
      },
      1,
    ],
    ['S4 limit list rejects an unknown tier', LimitRulesQueryDto, { verificationTier: 'GOLD' }, 1],
    ['S4 limit list rejects a bad effectiveAt', LimitRulesQueryDto, { effectiveAt: 'soon' }, 1],
    ['S4 limit list rejects limit 0', LimitRulesQueryDto, { limit: 0 }, 1],
    ['S4 limit list rejects limit 101', LimitRulesQueryDto, { limit: 101 }, 1],
    [
      'S4 limit list rejects an over-long cursor',
      LimitRulesQueryDto,
      { cursor: 'c'.repeat(513) },
      1,
    ],
    [
      'S5 biller rejects an empty service list',
      CreateBillerRequestDto,
      {
        code: 'ABC',
        name: 'ABC Biller',
        protocol: 'REST_JSON',
        adapterKey: 'abc',
        timeoutMs: 5000,
        settlementCycle: 'REAL_TIME',
        services: [],
      },
      1,
    ],
    [
      'S3 payment search accepts the documented query',
      PaymentSearchQueryDto,
      {
        state: 'COMPLETED',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-05T00:00:00.000Z',
        limit: 25,
        cursor: 'abc',
      },
      0,
    ],
    ['S3 payment search rejects limit 0', PaymentSearchQueryDto, { limit: 0 }, 1],
    ['S3 payment search rejects limit 101', PaymentSearchQueryDto, { limit: 101 }, 1],
    ['S3 payment search rejects an unknown state', PaymentSearchQueryDto, { state: 'LOST' }, 1],
    ['S3 payment search rejects a malformed from date', PaymentSearchQueryDto, { from: 'soon' }, 1],
    [
      'S3 payment search rejects an over-long cursor',
      PaymentSearchQueryDto,
      { cursor: 'c'.repeat(513) },
      1,
    ],
    ['S3 fee-rule list rejects limit 0', FeeRulesQueryDto, { limit: 0 }, 1],
    ['S3 fee-rule list rejects limit 101', FeeRulesQueryDto, { limit: 101 }, 1],
    ['S3 fee-rule list rejects a bad billerId', FeeRulesQueryDto, { billerId: 'nope' }, 1],
    ['S3 fee-rule list rejects a bad effectiveAt', FeeRulesQueryDto, { effectiveAt: 'soon' }, 1],
    ['S3 promotion list rejects an unknown status', PromotionsQueryDto, { status: 'LOST' }, 1],
    [
      'S3 fee-rule create rejects an unknown formula',
      CreateFeeRuleRequestDto,
      { billerId: uuid, formulaType: 'MAGIC', effectiveFrom: '2026-12-05T09:00:00.000Z' },
      1,
    ],
    [
      'S3 promotion update accepts the documented null dates',
      UpdatePromotionRequestDto,
      { startsAt: null, endsAt: null, feeOverrideEgp: null },
      0,
    ],
    [
      'S3 promotion update rejects an unknown status',
      UpdatePromotionRequestDto,
      { status: 'LOST' },
      1,
    ],
    ['S6 notifications reject an unknown status', NotificationsQueryDto, { status: 'LOST' }, 1],
    ['S7 daily totals require a date', DailyTotalsQueryDto, {}, 1],
  ])('%s', async (_title, type, value, expected) => {
    await expect(errors(type, value)).resolves.toBe(expected);
  });
});
