import { Module } from '@nestjs/common';
import { BillerCatalogCache } from './biller-catalog-cache.service';
import { BillerCatalogController } from './biller-catalog.controller';
import { InternalBillerController } from './internal-biller.controller';
import { BillerCatalogService } from './biller-catalog.service';
import { BillerValidator } from './biller-validator.service';
import { CachePort } from './ports/cache-port.port';
import { BillerRepository, PrismaBillerRepository } from './repositories/biller.repository';
import {
  BillerServiceRepository,
  PrismaBillerServiceRepository,
} from './repositories/biller-service.repository';
import {
  PrismaServiceInputFieldRepository,
  ServiceInputFieldRepository,
} from './repositories/service-input-field.repository';

@Module({
  controllers: [BillerCatalogController, InternalBillerController],
  providers: [
    { provide: BillerRepository, useClass: PrismaBillerRepository },
    PrismaBillerRepository,
    { provide: BillerServiceRepository, useClass: PrismaBillerServiceRepository },
    PrismaBillerServiceRepository,
    {
      provide: ServiceInputFieldRepository,
      useClass: PrismaServiceInputFieldRepository,
    },
    PrismaServiceInputFieldRepository,
    BillerCatalogService,
    BillerCatalogCache,
    BillerValidator,
    CachePort,
  ],
  exports: [BillerRepository, BillerServiceRepository, ServiceInputFieldRepository],
})
export class BillerCatalogModule {}
