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

    if (result.status !== 'ok') {
      throw new ServiceUnavailableException(result);
    }

    return result;
  }
}
