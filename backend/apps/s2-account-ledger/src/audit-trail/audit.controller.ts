import { Controller, Get, Param, Query } from '@nestjs/common';
import { AuditTrailService } from './audit-trail.service';
import { AuditSearchQueryDto } from './dto/audit.dto';

@Controller('audit-records')
export class AuditController {
  constructor(private readonly audit: AuditTrailService) {}

  @Get()
  searchAuditRecords(@Query() query: AuditSearchQueryDto): Promise<unknown> {
    return this.audit.searchAuditRecords(query);
  }

  @Get(':auditId')
  getAuditRecord(@Param('auditId') auditId: string): Promise<unknown> {
    return this.audit.getAuditRecord(auditId);
  }
}
