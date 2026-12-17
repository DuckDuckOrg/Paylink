import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import { PaymentAnalyticsRepository } from './repositories/payment-analytics.repository';
import type { DailyTotalsQueryDto } from '../reconciliation/dto/reconciliation.dto';
import { cairoBusinessDayRange } from '../common/business-day';

const PAYMENT_STATES = new Set(['COMPLETED']);
const FAILURE_STATES = new Set(['FAILED', 'REJECTED']);

@Injectable()
export class AdminAnalyticsService {
  constructor(protected readonly repository: PaymentAnalyticsRepository) {}

  async getDailyTotals(query: DailyTotalsQueryDto) {
    const { from, to } = cairoBusinessDayRange(query.date);
    const { rows, asOf, lagSeconds } = await this.repository.aggregateDaily(
      from,
      to,
      query.billerId,
    );

    let paymentCount = 0;
    let failureCount = 0;
    let paymentAmountEgp = Money.zero;
    let feeEgp = Money.zero;
    let commissionEgp = Money.zero;
    let failureAmountEgp = Money.zero;

    for (const row of rows) {
      if (PAYMENT_STATES.has(row.state)) {
        paymentCount += row.paymentCount;
        paymentAmountEgp = paymentAmountEgp.add(row.paymentAmountEgp);
        feeEgp = feeEgp.add(row.feeEgp);
        commissionEgp = commissionEgp.add(row.commissionEgp);
      } else if (FAILURE_STATES.has(row.state)) {
        failureCount += row.paymentCount;
        failureAmountEgp = failureAmountEgp.add(row.paymentAmountEgp);
      }
    }

    return {
      businessDate: query.date,
      billerId: query.billerId ?? null,
      asOf: asOf?.toISOString() ?? null,
      lagSeconds,
      paymentCount,
      paymentAmountEgp: paymentAmountEgp.amount,
      feeEgp: feeEgp.amount,
      commissionEgp: commissionEgp.amount,
      failureCount,
      failureAmountEgp: failureAmountEgp.amount,
    };
  }
}
