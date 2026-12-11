import { Controller, Get } from '@nestjs/common';
import { ServiceBoardService, ServiceStatus } from './service-board.service';

/** Public status board. S1 only: declared in the S1 AppModule, not in HealthModule. */
@Controller('health/services')
export class ServiceBoardController {
  constructor(private readonly serviceBoard: ServiceBoardService) {}

  @Get()
  async list(): Promise<{ services: ServiceStatus[] }> {
    return this.serviceBoard.list();
  }
}
