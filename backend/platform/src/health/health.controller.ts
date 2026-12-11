import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { HealthService, ReadinessResult } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  live() {
    return this.healthService.isAlive();
  }

  @Get('ready')
  async ready(): Promise<ReadinessResult> {
    const result = await this.healthService.isReady();

    // Redis is ephemeral: a cache outage degrades to 200. Postgres is the
    // source of truth for money, audit and idempotency, so its failure is 503.
    if (result.status === 'error') {
      throw new ServiceUnavailableException(result);
    }

    return result;
  }
}
