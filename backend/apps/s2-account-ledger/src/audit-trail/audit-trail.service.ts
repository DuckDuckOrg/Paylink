import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { AuditRecord } from './entities/audit-record.entity';
import { AuditRecordRepository } from './repositories/audit-record.repository';
import { AuditRedactor } from './audit-redactor.service';
import type { AuditSearchQueryDto } from './dto/audit.dto';
import type { ActorContext } from '../account-ledger/actor-context';

const READER_ROLES = ['SUPPORT', 'AUDITOR'];
const CURSOR_TTL_MS = 24 * 60 * 60 * 1000;

interface CursorPayload {
  id: string;
  exp: number;
  f: string;
}

function fingerprint(query: AuditSearchQueryDto, from?: Date, to?: Date): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        query.actorType ?? null,
        query.actorId ?? null,
        query.action ?? null,
        query.entityType ?? null,
        query.entityId ?? null,
        query.paymentRef ?? null,
        from?.toISOString() ?? null,
        to?.toISOString() ?? null,
      ]),
      'utf8',
    )
    .digest('hex')
    .slice(0, 16);
}

function encodeCursor(auditId: string, filter: string): string {
  const payload: CursorPayload = {
    id: auditId,
    exp: Date.now() + CURSOR_TTL_MS,
    f: filter,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(value: string, filter: string): string {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as CursorPayload;
    if (!isUUID(parsed.id) || typeof parsed.exp !== 'number') throw new Error();
    if (parsed.exp < Date.now()) throw new Error();
    if (parsed.f !== filter) throw new Error();
    return parsed.id;
  } catch {
    throw new BadRequestException('cursor is invalid or expired');
  }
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
    const filter = fingerprint(query, from, to);

    let cursorId: string | undefined;
    if (query.cursor) {
      cursorId = decodeCursor(query.cursor, filter);
      // A well-formed cursor for a missing row is not silently an empty page.
      if (!(await this.repository.findById(cursorId))) {
        throw new BadRequestException('cursor is invalid or expired');
      }
    }

    const rows = await this.repository.search({
      actorType: query.actorType,
      actorId: query.actorId,
      action: query.action,
      entityType: query.entityType,
      entityId: query.entityId,
      paymentRef: query.paymentRef,
      from,
      to,
      cursor: cursorId,
      // One extra row tells us whether another page exists.
      limit: limit + 1,
    });

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((record) => this.view(record)),
      nextCursor: rows.length > limit && last ? encodeCursor(last.auditId, filter) : null,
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
      actorId: record.actorId,
      actorLabel: this.redactor.redactPii(record.actorLabel),
      action: record.action,
      entityType: entity.entityType,
      entityId: entity.entityId,
      paymentRef: entity.paymentRef,
      reason: record.reason ? this.redactor.redactPii(record.reason) : null,
      occurredAt: record.occurredAt.toISOString(),
      retentionUntil: record.retentionUntil.toISOString(),
    };
  }
}
