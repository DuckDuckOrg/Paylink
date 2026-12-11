import { Module } from '@nestjs/common';
import { AuditController } from './audit.controller';
import { AuditRecordFactory } from './audit-record-factory.service';
import { AuditRedactor } from './audit-redactor.service';
import { AuditRetentionPolicy } from './audit-retention-policy.service';
import { AuditTrailService } from './audit-trail.service';
import {
  AuditRecordRepository,
  PrismaAuditRecordRepository,
} from './repositories/audit-record.repository';

@Module({
  controllers: [AuditController],
  providers: [
    { provide: AuditRecordRepository, useClass: PrismaAuditRecordRepository },
    PrismaAuditRecordRepository,
    AuditTrailService,
    AuditRecordFactory,
    AuditRetentionPolicy,
    AuditRedactor,
  ],
  exports: [AuditRecordRepository],
})
export class AuditTrailModule {}
