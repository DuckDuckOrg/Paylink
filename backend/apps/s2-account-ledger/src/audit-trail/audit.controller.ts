import { Controller, Get, Headers, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { actorFromHeaders } from '../account-ledger/actor-context';
import { AuditTrailService } from './audit-trail.service';
import { AuditSearchQueryDto } from './dto/audit.dto';

type HeaderMap = Record<string, string | string[] | undefined>;

@Controller('audit-records')
export class AuditController {
  constructor(private readonly audit: AuditTrailService) {}

  @Get()
  searchAuditRecords(
    @Query() query: AuditSearchQueryDto,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.audit.searchAuditRecords(query, actorFromHeaders(headers));
  }

  @Get(':auditId')
  getAuditRecord(
    @Param('auditId', new ParseUUIDPipe()) auditId: string,
    @Headers() headers: HeaderMap,
  ): Promise<unknown> {
    return this.audit.getAuditRecord(auditId, actorFromHeaders(headers));
  }
}
