import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { AuditRecord } from '@prisma/client';
import { AuditRecordRepository } from './repositories/audit-record.repository';
import { AuditRedactor } from './audit-redactor.service';
import type { AuditSearchQueryDto } from './dto/audit.dto';
import { ActorContext } from '../account-ledger/actor-context';

const READER_ROLES = ['SUPPORT', 'AUDITOR'];

function encodeCursor(auditId: string): string {
  return Buffer.from(auditId, 'utf8').toString('base64url');
}

function decodeCursor(value: string): string {
  const auditId = Buffer.from(value, 'base64url').toString('utf8');
  if (!isUUID(auditId)) throw new BadRequestException('cursor is invalid');
  return auditId;
}

@Injectable()
export class AuditTrailService {
  constructor(
    protected readonly repository: AuditRecordRepository,
    private readonly redactor: AuditRedactor,
  ) {}

  async searchAuditRecords(query: AuditSearchQueryDto, actor: ActorContext) {
    this.requireReader(actor);
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from > to) {
      throw new BadRequestException('from must be before to');
    }
    const limit = query.limit ?? 25;

    const rows = await this.repository.search({
      actorType: query.actorType,
      actorId: query.actorId,
      action: query.action,
      entityType: query.entityType,
      entityId: query.entityId,
      paymentRef: query.paymentRef,
      from,
      to,
      cursor: query.cursor ? decodeCursor(query.cursor) : undefined,
      // One extra row tells us whether another page exists.
      limit: limit + 1,
    });

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((record) => this.view(record)),
      nextCursor: rows.length > limit && last ? encodeCursor(last.auditId) : null,
    };
  }

  async getAuditRecord(auditId: string, actor: ActorContext) {
    this.requireReader(actor);
    const record = await this.repository.findById(auditId);
    if (!record) throw new NotFoundException('Audit record not found');
    return this.view(record);
  }

  private requireReader(actor: ActorContext): void {
    const allowed =
      actor.actorType === 'STAFF' && actor.roles.some((role) => READER_ROLES.includes(role));
    if (!allowed) throw new ForbiddenException('SUPPORT or AUDITOR role is required');
  }

  private view(record: AuditRecord) {
    const entity = this.redactor.redactEntity({
      entityType: record.entityType,
      entityId: record.entityId,
      paymentRef: record.paymentRef,
    });
    return {
      auditId: record.auditId,
      actorType: record.actorType,
      actorLabel: this.redactor.redactPii(record.actorLabel),
      action: record.action,
      entityType: entity.entityType,
      entityId: entity.entityId,
      paymentRef: entity.paymentRef,
      reason: record.reason ? this.redactor.redactPii(record.reason) : null,
      occurredAt: record.occurredAt.toISOString(),
    };
  }
}
