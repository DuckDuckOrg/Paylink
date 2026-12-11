import { Controller, Get, Query } from '@nestjs/common';
import { AdminAnalyticsService } from './admin-analytics.service';
import { DailyTotalsQueryDto } from '../reconciliation/dto/reconciliation.dto';

@Controller('admin/analytics')
export class AdminAnalyticsController {
  constructor(private readonly analytics: AdminAnalyticsService) {}

  @Get('daily-totals')
  getDailyTotals(@Query() query: DailyTotalsQueryDto): Promise<unknown> {
    return this.analytics.getDailyTotals(query);
  }
}
