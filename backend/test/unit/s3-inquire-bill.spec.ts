import { jest } from '@jest/globals';
import {
  GatewayTimeoutException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { FeeCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-calculator.service';
import { FlatFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/flat-fee-strategy.service';
import { PercentWithFloorStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/percent-with-floor-strategy.service';
import { TieredFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/tiered-fee-strategy.service';
import { ZeroFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/zero-fee-strategy.service';
import { PromotionPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/promotion-policy.service';
import { RoundingPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/rounding-policy.service';
import { QuoteFactory } from '../../apps/s3-payment-orchestration/src/fees-commissions/quote-factory.service';

const BILLER_ID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
const SERVICE_ID = '4f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e22';
const ACTOR_ID = '00000000-0000-4000-8000-000000000001';

const catalogService = (overrides: Record<string, unknown> = {}) => ({
  billerId: BILLER_ID,
  billerCode: 'ELECTROCO',
  billerEnabled: true,
  settlementCycle: 'REAL_TIME',
  serviceId: SERVICE_ID,
  serviceEnabled: true,
  inputFields: [
    {
      fieldName: 'meterNumber',
      dataType: 'STRING',
      required: true,
      validationRegex: '^M-[0-9]+$',
      displayOrder: 1,
    },
  ],
  ...overrides,
});

const feeRule = () => ({
  feeRuleId: 'fee-rule-1',
  billerId: BILLER_ID,
  version: 3,
  formulaType: 'FLAT' as const,
  flatAmountEgp: '2.50',
  rateBps: null,
  minFeeEgp: null,
  maxFeeEgp: null,
  tierThresholdEgp: null,
  effectiveFrom: new Date('2026-12-01T00:00:00Z'),
  effectiveTo: null,
  createdByStaffId: 'staff-1',
});

describe('S3-PAY-01 - inquireBill', () => {
  const makeHarness = () => {
    const rounding = new RoundingPolicy();
    const calculator = new FeeCalculator(
      new FlatFeeStrategy(),
      new PercentWithFloorStrategy(rounding),
      new TieredFeeStrategy(),
      new ZeroFeeStrategy(),
      new PromotionPolicy(),
    );
    const quoteFactory = new QuoteFactory(calculator);
    const catalog = { getService: jest.fn(async () => catalogService()) };
    const integration = {
      inquire: jest.fn(async () => ({ amountEgp: '350.00', currency: 'EGP' })),
    };
    const feeRules = { findEffective: jest.fn(async () => feeRule()) };
    const promotions = { findActive: jest.fn(async () => null) };
    const quotes = {
      create: jest.fn(async (data: Record<string, unknown>) => ({
        quoteId: 'quote-1',
        createdAt: new Date('2026-12-18T10:00:00Z'),
        consumedAt: null,
        ...data,
      })),
    };
    const paymentRepo = {};
    const service = new PaymentsService(
      paymentRepo as never,
      catalog as never,
      integration as never,
      feeRules as never,
      promotions as never,
      quotes as never,
      quoteFactory,
    );
    return { service, catalog, integration, feeRules, promotions, quotes };
  };

  it('S3-PAY-01 - creates a 5-minute quote for a live biller without moving funds', async () => {
    const { service, integration, quotes } = makeHarness();

    const quote = await service.inquireBill(
      BILLER_ID,
      SERVICE_ID,
      { fields: [{ fieldName: 'meterNumber', value: 'M-123' }] },
      { actorId: ACTOR_ID, actorType: 'CUSTOMER' },
    );

    expect(integration.inquire).toHaveBeenCalledWith(
      expect.objectContaining({ billerId: BILLER_ID, serviceId: SERVICE_ID }),
    );
    expect(quotes.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: ACTOR_ID,
        billerServiceId: SERVICE_ID,
        feeRuleVersion: 3,
        amountEgp: '350.00',
        feeEgp: '2.50',
        totalEgp: '352.50',
      }),
    );
    expect(quote).toMatchObject({
      quoteId: 'quote-1',
      billerId: BILLER_ID,
      serviceId: SERVICE_ID,
      amountEgp: '350.00',
      feeEgp: '2.50',
      totalEgp: '352.50',
      currency: 'EGP',
      feeRuleVersion: 3,
      promotionId: null,
    });
  });

  it('S3-PAY-01 - batch-only NetCo uses request.amountEgp and skips live inquiry', async () => {
    const { service, catalog, integration } = makeHarness();
    catalog.getService.mockResolvedValueOnce(
      catalogService({ billerCode: 'NETCO', settlementCycle: 'BATCH' }),
    );

    const quote = await service.inquireBill(
      BILLER_ID,
      SERVICE_ID,
      { fields: [{ fieldName: 'meterNumber', value: 'M-123' }], amountEgp: '250.00' },
      { actorId: ACTOR_ID, actorType: 'CUSTOMER' },
    );

    expect(integration.inquire).not.toHaveBeenCalled();
    expect(quote).toMatchObject({ amountEgp: '250.00', feeEgp: '2.50', totalEgp: '252.50' });
  });

  it('S3-PAY-01 - batch-only NetCo rejects missing amountEgp with 422', async () => {
    const { service, catalog } = makeHarness();
    catalog.getService.mockResolvedValueOnce(
      catalogService({ billerCode: 'NETCO', settlementCycle: 'BATCH' }),
    );

    await expect(
      service.inquireBill(
        BILLER_ID,
        SERVICE_ID,
        { fields: [{ fieldName: 'meterNumber', value: 'M-123' }] },
        { actorId: ACTOR_ID, actorType: 'CUSTOMER' },
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('S3-PAY-01 - disabled biller returns 422 BILLER_DISABLED', async () => {
    const { service, catalog } = makeHarness();
    catalog.getService.mockResolvedValueOnce(catalogService({ billerEnabled: false }));

    await expect(
      service.inquireBill(
        BILLER_ID,
        SERVICE_ID,
        { fields: [{ fieldName: 'meterNumber', value: 'M-123' }] },
        { actorId: ACTOR_ID, actorType: 'CUSTOMER' },
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('S3-PAY-01 - unknown biller or service returns 404', async () => {
    const { service, catalog } = makeHarness();
    catalog.getService.mockResolvedValueOnce(null);

    await expect(
      service.inquireBill(
        BILLER_ID,
        SERVICE_ID,
        { fields: [{ fieldName: 'meterNumber', value: 'M-123' }] },
        { actorId: ACTOR_ID, actorType: 'CUSTOMER' },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('S3-PAY-01 - invalid input field against regex returns 422', async () => {
    const { service, integration } = makeHarness();

    await expect(
      service.inquireBill(
        BILLER_ID,
        SERVICE_ID,
        { fields: [{ fieldName: 'meterNumber', value: 'BAD' }] },
        { actorId: ACTOR_ID, actorType: 'CUSTOMER' },
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(integration.inquire).not.toHaveBeenCalled();
  });

  it('S3-PAY-01 - biller timeout maps to 504 GatewayTimeoutException', async () => {
    const { service, integration } = makeHarness();
    integration.inquire.mockRejectedValueOnce(new GatewayTimeoutException('timeout'));

    await expect(
      service.inquireBill(
        BILLER_ID,
        SERVICE_ID,
        { fields: [{ fieldName: 'meterNumber', value: 'M-123' }] },
        { actorId: ACTOR_ID, actorType: 'CUSTOMER' },
      ),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);
  });
});
