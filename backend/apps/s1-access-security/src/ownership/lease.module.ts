import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { LeaseService } from './lease.service';
import {
  PrismaServiceLeaseRepository,
  ServiceLeaseRepository,
} from './repositories/service-lease.repository';

@Module({
  imports: [DatabaseModule],
  providers: [
    { provide: ServiceLeaseRepository, useClass: PrismaServiceLeaseRepository },
    PrismaServiceLeaseRepository,
    LeaseService,
  ],
  exports: [LeaseService, ServiceLeaseRepository],
})
export class LeaseModule {}
