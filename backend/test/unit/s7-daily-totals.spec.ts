import { BadRequestException } from '@nestjs/common';
import { AdminAnalyticsService } from '../../apps/s7-reconciliation/src/admin-analytics/admin-analytics.service';
import { cairoBusinessDayRange } from '../../apps/s7-reconciliation/src/common/business-day';
import type { DailyTotalsQueryDto } from '../../apps/s7-reconciliation/src/reconciliation/dto/reconciliation.dto';
import { FakePaymentAnalyticsRepository, makeAnalyticsRow } from '../harness/s7-fakes';

function build() {
  const repository = new FakePaymentAnalyticsRepository();
  const service = new AdminAnalyticsService(repository);
  return { repository, service };
}

const query = (overrides: Partial<DailyTotalsQueryDto> = {}): DailyTotalsQueryDto =>
  ({ date: '2026-12-03', ...overrides }) as DailyTotalsQueryDto;

describe('S7-ANALYTICS-01 - daily payment totals', () => {
  it('sums COMPLETED payment metrics and FAILED/REJECTED failures', async () => {
    const h = build();
    h.repository.rows = [
      makeAnalyticsRow('COMPLETED', {
        paymentCount: 10,
        paymentAmountEgp: '100.10',
        feeEgp: '1.20',
        commissionEgp: '0.50',
      }),
      makeAnalyticsRow('COMPLETED', {
        paymentCount: 2,
        paymentAmountEgp: '20.20',
        feeEgp: '0.30',
        commissionEgp: '0.10',
      }),
      makeAnalyticsRow('FAILED', { paymentCount: 3, paymentAmountEgp: '30.00' }),
      makeAnalyticsRow('REJECTED', { paymentCount: 1, paymentAmountEgp: '5.00' }),
      makeAnalyticsRow('UNKNOWN', { paymentCount: 9, paymentAmountEgp: '90.00' }),
      makeAnalyticsRow('REFUNDED', { paymentCount: 4, paymentAmountEgp: '40.00' }),
    ];

    await expect(h.service.getDailyTotals(query())).resolves.toEqual({
      businessDate: '2026-12-03',
      billerId: null,
      asOf: null,
      lagSeconds: null,
      paymentCount: 12,
      paymentAmountEgp: '120.30',
      feeEgp: '1.50',
      commissionEgp: '0.60',
      failureCount: 4,
      failureAmountEgp: '35.00',
    });
  });

  it('passes the optional biller filter through and echoes it', async () => {
    const h = build();
    const billerId = '66666666-6666-4666-8666-666666666666';

    const totals = await h.service.getDailyTotals(query({ billerId }));

    expect(h.repository.lastQuery?.billerId).toBe(billerId);
    expect(totals.billerId).toBe(billerId);
  });

  it('exposes the projection watermark and its ingestion lag', async () => {
    const h = build();
    h.repository.asOf = new Date('2026-12-03T10:00:05.000Z');
    h.repository.lagSeconds = 5;

    await expect(h.service.getDailyTotals(query())).resolves.toMatchObject({
      asOf: '2026-12-03T10:00:05.000Z',
      lagSeconds: 5,
    });
  });

  it('returns zeros for a day without projections', async () => {
    const h = build();
    await expect(h.service.getDailyTotals(query())).resolves.toMatchObject({
      paymentCount: 0,
      paymentAmountEgp: '0.00',
      feeEgp: '0.00',
      commissionEgp: '0.00',
      failureCount: 0,
      failureAmountEgp: '0.00',
    });
  });

  it('keeps two-place decimal precision', async () => {
    const h = build();
    h.repository.rows = [
      makeAnalyticsRow('COMPLETED', { paymentAmountEgp: '0.10', feeEgp: '0.10' }),
      makeAnalyticsRow('COMPLETED', { paymentAmountEgp: '0.20', feeEgp: '0.20' }),
    ];

    const totals = await h.service.getDailyTotals(query());
    expect(totals.paymentAmountEgp).toBe('0.30');
    expect(totals.feeEgp).toBe('0.30');
  });

  it('rejects an impossible date with 400', async () => {
    const h = build();
    await expect(h.service.getDailyTotals(query({ date: '2026-02-31' }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('S7-ANALYTICS-01 - Cairo business-day boundaries', () => {
  it('uses EET (UTC+2) in winter', () => {
    expect(cairoBusinessDayRange('2026-01-15')).toEqual({
      from: new Date('2026-01-14T22:00:00.000Z'),
      to: new Date('2026-01-15T22:00:00.000Z'),
    });
  });

  it('uses EEST (UTC+3) in summer', () => {
    expect(cairoBusinessDayRange('2026-07-01')).toEqual({
      from: new Date('2026-06-30T21:00:00.000Z'),
      to: new Date('2026-07-01T21:00:00.000Z'),
    });
  });

  it('handles the 23-hour DST start day and the 25-hour DST end day', () => {
    expect(cairoBusinessDayRange('2026-04-24')).toEqual({
      from: new Date('2026-04-23T22:00:00.000Z'),
      to: new Date('2026-04-24T21:00:00.000Z'),
    });
    expect(cairoBusinessDayRange('2026-10-29')).toEqual({
      from: new Date('2026-10-28T21:00:00.000Z'),
      to: new Date('2026-10-29T22:00:00.000Z'),
    });
  });

  it('does not depend on the process timezone', () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = 'America/New_York';
      expect(cairoBusinessDayRange('2026-01-15').from.toISOString()).toBe(
        '2026-01-14T22:00:00.000Z',
      );
      process.env.TZ = 'Asia/Tokyo';
      expect(cairoBusinessDayRange('2026-07-01').from.toISOString()).toBe(
        '2026-06-30T21:00:00.000Z',
      );
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});
