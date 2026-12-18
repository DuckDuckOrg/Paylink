import { Injectable } from '@nestjs/common';
import { AuditPort } from '../ports/audit-port.port';
import { AuditEntry, AuditRecordRepository } from '../repositories/audit-record.repository';

@Injectable()
export class RepositoryAuditAdapter extends AuditPort {
  constructor(private readonly audit: AuditRecordRepository) {
    super();
  }

  async record(entry: AuditEntry): Promise<void> {
    await this.audit.append(entry);
  }
}
