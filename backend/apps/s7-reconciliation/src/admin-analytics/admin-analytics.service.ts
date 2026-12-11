import { Injectable, NotImplementedException } from '@nestjs/common';
import { PaymentAnalyticsRepository } from './repositories/payment-analytics.repository';
import type { DailyTotalsQueryDto } from '../reconciliation/dto/reconciliation.dto';

@Injectable()
export class AdminAnalyticsService {
  constructor(protected readonly repository: PaymentAnalyticsRepository) {}

  async getDailyTotals(_query: DailyTotalsQueryDto): Promise<never> {
    throw new NotImplementedException('analytics.dailyTotals');
  }
}
