import { HttpException } from '@nestjs/common';
import { BillerIntegrationError } from '../../apps/s3-payment-orchestration/src/payments/ports/biller-integration-port.port';
import { actor, buildS3, feeRule, uuid } from '../doubles/s3-fakes';

const BILLER = uuid(10);
const SERVICE = uuid(11);

async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const response = (error as HttpException).getResponse() as { code?: string };
    return response?.code ?? 'NO_CODE';
  }
  throw new Error('expected the call to reject');
}

function seedRule(context: ReturnType<typeof buildS3>) {
  context.feeRules.rows.push(
    feeRule({ billerId: BILLER, formulaType: 'FLAT', flatAmountEgp: '2.50' }),
  );
}

describe('S3-PAY-01 - inquireBill', () => {
  it('S3-PAY-01 - creates a five-minute quote and moves no funds', async () => {
    const s3 = buildS3();
    seedRule(s3);
    s3.catalog.add({ serviceId: SERVICE, billerId: BILLER });

    const view = await s3.service.inquireBill(
      BILLER,
      SERVICE,
      { fields: [{ fieldName: 'meter', value: 'ELC-1' }] },
      actor(),
    );

    const quote = s3.quoteRows.rows.get(view.quoteId)!;
    expect(quote.amountEgp.toFixed(2)).toBe('100.00');
    expect(quote.feeEgp.toFixed(2)).toBe('2.50');
    expect(quote.totalEgp.toFixed(2)).toBe('102.50');
    expect((quote.expiresAt.getTime() - quote.createdAt.getTime()) / 1000).toBe(300);
    expect(view).toMatchObject({ billerId: BILLER, serviceId: SERVICE, feeRuleVersion: 1 });
    expect(s3.ledger.calls).toEqual([]);
    expect(s3.ledger.holdCount).toBe(0);
  });

  it('S3-PAY-01 - a live biller returns the amount and the fee is added', async () => {
    const s3 = buildS3();
    seedRule(s3);
    s3.catalog.add({ serviceId: SERVICE, billerId: BILLER });
    s3.biller.inquiryResult = { amountEgp: '150.00', reference: 'B-9' };

    const view = await s3.service.inquireBill(
      BILLER,
      SERVICE,
      { amountEgp: '999.00', fields: [{ fieldName: 'meter', value: 'ELC-1' }] },
      actor(),
    );

    expect(view.amountEgp).toBe('150.00');
    expect(view.totalEgp).toBe('152.50');
  });

  it('S3-PAY-01 - a batch-only biller requires amountEgp and skips the biller inquiry', async () => {
    const s3 = buildS3();
    seedRule(s3);
    s3.catalog.add({ serviceId: SERVICE, billerId: BILLER, batchOnly: true });

    await expect(
      errorCode(
        s3.service.inquireBill(
          BILLER,
          SERVICE,
          { fields: [{ fieldName: 'meter', value: 'ELC-1' }] },
          actor(),
        ),
      ),
    ).resolves.toBe('AMOUNT_REQUIRED');

    const view = await s3.service.inquireBill(
      BILLER,
      SERVICE,
      { amountEgp: '75.00', fields: [{ fieldName: 'meter', value: 'ELC-1' }] },
      actor(),
    );
    expect(view.amountEgp).toBe('75.00');
    expect(s3.biller.inquiryCalls).toEqual([]);
  });

  it('S3-PAY-01 - a disabled biller service returns 422 BILLER_DISABLED', async () => {
    const s3 = buildS3();
    seedRule(s3);
    s3.catalog.add({ serviceId: SERVICE, billerId: BILLER, enabled: false });

    await expect(
      errorCode(
        s3.service.inquireBill(
          BILLER,
          SERVICE,
          { fields: [{ fieldName: 'meter', value: 'ELC-1' }] },
          actor(),
        ),
      ),
    ).resolves.toBe('BILLER_DISABLED');
  });

  it('S3-PAY-01 - an unknown biller service returns 404', async () => {
    const s3 = buildS3();
    await expect(
      errorCode(
        s3.service.inquireBill(
          BILLER,
          SERVICE,
          { fields: [{ fieldName: 'meter', value: 'ELC-1' }] },
          actor(),
        ),
      ),
    ).resolves.toBe('NOT_FOUND');
  });

  it('S3-PAY-01 - a field that fails the catalog regex returns 422 INVALID_FIELD_VALUE', async () => {
    const s3 = buildS3();
    seedRule(s3);
    s3.catalog.add({ serviceId: SERVICE, billerId: BILLER });

    await expect(
      errorCode(
        s3.service.inquireBill(
          BILLER,
          SERVICE,
          { fields: [{ fieldName: 'meter', value: 'bad value!' }] },
          actor(),
        ),
      ),
    ).resolves.toBe('INVALID_FIELD_VALUE');
  });

  it('S3-PAY-01 - a biller transport failure is 502 and an inquiry timeout is 504', async () => {
    const s3 = buildS3();
    seedRule(s3);
    s3.catalog.add({ serviceId: SERVICE, billerId: BILLER });

    s3.biller.inquiryError = new BillerIntegrationError('TRANSPORT', 'billers down');
    await expect(
      errorCode(
        s3.service.inquireBill(
          BILLER,
          SERVICE,
          { fields: [{ fieldName: 'meter', value: 'ELC-1' }] },
          actor(),
        ),
      ),
    ).resolves.toBe('BILLER_UNAVAILABLE');

    s3.biller.inquiryError = new BillerIntegrationError('TIMEOUT', 'too slow');
    await expect(
      errorCode(
        s3.service.inquireBill(
          BILLER,
          SERVICE,
          { fields: [{ fieldName: 'meter', value: 'ELC-1' }] },
          actor(),
        ),
      ),
    ).resolves.toBe('BILLER_TIMEOUT');
  });

  it('S3-PAY-01 - a repeated inquiry creates a new quote', async () => {
    const s3 = buildS3();
    seedRule(s3);
    s3.catalog.add({ serviceId: SERVICE, billerId: BILLER });
    const request = { fields: [{ fieldName: 'meter', value: 'ELC-1' }] };

    const first = await s3.service.inquireBill(BILLER, SERVICE, request, actor());
    const second = await s3.service.inquireBill(BILLER, SERVICE, request, actor());

    expect(first.quoteId).not.toBe(second.quoteId);
    expect(s3.quoteRows.rows.size).toBe(2);
  });
});
