import { Controller, Get, Param } from '@nestjs/common';
import { BillerCatalogService } from './biller-catalog.service';

/** Internal routes are called by another service, not published through S1. */
@Controller('internal/billers')
export class InternalBillerController {
  constructor(private readonly catalog: BillerCatalogService) {}

  @Get(':code/webhook-secret')
  webhookSecret(@Param('code') code: string): Promise<{ secret: string }> {
    return this.catalog.webhookSecret(code);
  }
}
