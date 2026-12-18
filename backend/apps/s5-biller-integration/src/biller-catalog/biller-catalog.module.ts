import { Module } from '@nestjs/common';
import { BillerCatalogController } from './biller-catalog.controller';
import { InternalBillerController } from './internal-biller.controller';
import { BillerCatalogService } from './biller-catalog.service';
import { BillerValidator } from './biller-validator.service';
import { BillerRepository, PrismaBillerRepository } from './repositories/biller.repository';
import {
  BillerCatalogWriter,
  PrismaBillerCatalogWriter,
} from './repositories/biller-catalog-writer.repository';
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
    { provide: BillerCatalogWriter, useClass: PrismaBillerCatalogWriter },
    PrismaBillerCatalogWriter,
    BillerCatalogService,
    BillerValidator,
  ],
  exports: [BillerRepository, BillerServiceRepository, ServiceInputFieldRepository],
})
export class BillerCatalogModule {}
