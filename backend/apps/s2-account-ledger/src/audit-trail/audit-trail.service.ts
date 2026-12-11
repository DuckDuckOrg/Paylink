import { Injectable, NotImplementedException } from '@nestjs/common';
import { AuditRecordRepository } from './repositories/audit-record.repository';
import type { AuditSearchQueryDto } from './dto/audit.dto';

@Injectable()
export class AuditTrailService {
  constructor(protected readonly repository: AuditRecordRepository) {}

  async searchAuditRecords(_query: AuditSearchQueryDto): Promise<never> {
    throw new NotImplementedException('audit.search');
  }

  async getAuditRecord(_auditId: string): Promise<never> {
    throw new NotImplementedException('audit.get');
  }
}
