import { randomUUID } from 'node:crypto';
import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { AuditRecord, Prisma } from '@prisma/client';
import { AuditTrailService } from '../../apps/s2-account-ledger/src/audit-trail/audit-trail.service';
import { AuditRedactor } from '../../apps/s2-account-ledger/src/audit-trail/audit-redactor.service';
import { AuditRecordRepository } from '../../apps/s2-account-ledger/src/audit-trail/repositories/audit-record.repository';
import type { AuditSearchFilter } from '../../apps/s2-account-ledger/src/audit-trail/dto/audit-search.filter';
import type { AuditSearchQueryDto } from '../../apps/s2-account-ledger/src/audit-trail/dto/audit.dto';
import {
  ActorContext,
  actorFromHeaders,
} from '../../apps/s2-account-ledger/src/account-ledger/actor-context';

class FakeAuditRepository extends AuditRecordRepository {
  rows: AuditRecord[] = [];
  lastFilter?: AuditSearchFilter;

  async append(record: AuditRecord) {
    this.rows.push(record);
    return record;
  }
  async findById(id: string) {
    return this.rows.find((row) => row.auditId === id) ?? null;
  }
  async search(filter: AuditSearchFilter) {
    this.lastFilter = filter;
    return this.rows;
  }
  async findMany() {
    return this.rows;
  }
  async create(data: Prisma.AuditRecordCreateInput) {
    return data as unknown as AuditRecord;
  }
}

const actor = (actorType: ActorContext['actorType'], roles: string[]): ActorContext => ({
  actorId: randomUUID(),
  actorType,
  roles,
});

const auditRecord = (overrides: Partial<AuditRecord> = {}): AuditRecord =>
  ({
    auditId: randomUUID(),
    actorType: 'STAFF',
    actorId: randomUUID(),
    actorLabel: 'support:mona',
    action: 'ACCOUNT_BLOCK',
    entityType: 'AccountBlock',
    entityId: randomUUID(),
    paymentRef: null,
    reason: 'Customer reported unauthorized activity.',
    occurredAt: new Date('2026-12-04T18:06:00Z'),
    retentionUntil: new Date('2033-12-04T18:06:00Z'),
    ...overrides,
  }) as AuditRecord;

function build() {
  const repository = new FakeAuditRepository();
  const redactor = new AuditRedactor();
  const service = new AuditTrailService(repository, redactor);
  return { repository, redactor, service };
}

const query = (overrides: Partial<AuditSearchQueryDto> = {}): AuditSearchQueryDto =>
  ({ limit: 25, ...overrides }) as AuditSearchQueryDto;

describe('S2-AUDIT-01/02 - audit search and detail', () => {
  it('S2-AUDIT-01 - SUPPORT searches with filters and gets redacted views', async () => {
    const h = build();
    const row = auditRecord({
      reason: 'Call customer on 01012345678 or 29001011234567.',
    });
    h.repository.rows = [row];

    const page = await h.service.searchAuditRecords(
      query({
        actorType: 'STAFF',
        actorId: randomUUID(),
        action: 'ACCOUNT_BLOCK',
        from: '2026-12-01T00:00:00Z',
        to: '2026-12-31T00:00:00Z',
        limit: 10,
      }),
      actor('STAFF', ['SUPPORT']),
    );

    expect(h.repository.lastFilter).toMatchObject({
      action: 'ACCOUNT_BLOCK',
      limit: 11,
    });
    expect(h.repository.lastFilter?.from?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(page.items[0].reason).toBe('Call customer on 010******78 or [redacted-national-id].');
    expect(page.items[0]).not.toHaveProperty('actorId');
    expect(page.items[0]).not.toHaveProperty('retentionUntil');
    expect(page.nextCursor).toBeNull();
  });

  it('S2-AUDIT-01 - AUDITOR is allowed and a customer is 403', async () => {
    const h = build();
    h.repository.rows = [auditRecord()];

    await expect(
      h.service.searchAuditRecords(query(), actor('STAFF', ['AUDITOR'])),
    ).resolves.toMatchObject({ items: expect.any(Array) });
    await expect(
      h.service.searchAuditRecords(query(), actor('CUSTOMER', [])),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S2-AUDIT-01 - a missing actor context is 401', () => {
    expect(() => actorFromHeaders({})).toThrow(UnauthorizedException);
  });

  it('S2-AUDIT-01 - returns a cursor only when another page exists', async () => {
    const h = build();
    const rows = [auditRecord(), auditRecord(), auditRecord()];
    h.repository.rows = rows;

    const page = await h.service.searchAuditRecords(
      query({ limit: 2 }),
      actor('STAFF', ['SUPPORT']),
    );

    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBe(Buffer.from(rows[1].auditId, 'utf8').toString('base64url'));
  });

  it('S2-AUDIT-01 - the next request decodes the cursor', async () => {
    const h = build();
    const rows = [auditRecord(), auditRecord(), auditRecord()];
    h.repository.rows = rows;
    const first = await h.service.searchAuditRecords(
      query({ limit: 2 }),
      actor('STAFF', ['SUPPORT']),
    );

    await h.service.searchAuditRecords(
      query({ limit: 2, cursor: first.nextCursor! }),
      actor('STAFF', ['SUPPORT']),
    );

    expect(h.repository.lastFilter?.cursor).toBe(rows[1].auditId);
  });

  it('S2-AUDIT-01 - a malformed cursor is 400', async () => {
    const h = build();
    await expect(
      h.service.searchAuditRecords(query({ cursor: 'not-a-cursor' }), actor('STAFF', ['SUPPORT'])),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('S2-AUDIT-01 - from after to is 400', async () => {
    const h = build();
    await expect(
      h.service.searchAuditRecords(
        query({ from: '2026-12-31T00:00:00Z', to: '2026-12-01T00:00:00Z' }),
        actor('STAFF', ['SUPPORT']),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('S2-AUDIT-02 - detail returns one redacted record', async () => {
    const h = build();
    const row = auditRecord({
      actorLabel: 'support:01012345678',
      reason: 'Card 4242 4242 4242 4242 and mail mona@example.com',
    });
    h.repository.rows = [row];

    const view = await h.service.getAuditRecord(row.auditId, actor('STAFF', ['SUPPORT']));

    expect(view.auditId).toBe(row.auditId);
    expect(view.actorLabel).toBe('support:010******78');
    expect(view.reason).toBe('Card [redacted-card:4242] and mail [redacted-email]');
  });

  it('S2-AUDIT-02 - a missing record is 404', async () => {
    const h = build();
    await expect(
      h.service.getAuditRecord(randomUUID(), actor('STAFF', ['AUDITOR'])),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('S2-AUDIT-02 - an auditor reads any record and a customer is 403', async () => {
    const h = build();
    const row = auditRecord();
    h.repository.rows = [row];

    await expect(
      h.service.getAuditRecord(row.auditId, actor('STAFF', ['AUDITOR'])),
    ).resolves.toMatchObject({ auditId: row.auditId });
    await expect(h.service.getAuditRecord(row.auditId, actor('AGENT', []))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe('Audit redaction', () => {
  it('masks phones, national IDs, card numbers and emails but not UUIDs', () => {
    const redactor = new AuditRedactor();
    const uuid = randomUUID();

    const redacted = redactor.redactPii(
      `phone 01012345678 nid 29001011234567 card 4242 4242 4242 4242 ` +
        `pan 4242424242424242 email mona@example.com ref ${uuid}`,
    );

    expect(redacted).toContain('010******78');
    expect(redacted).toContain('[redacted-national-id]');
    expect(redacted).toContain('[redacted-card:4242]');
    expect(redacted).toContain('[redacted-email]');
    expect(redacted).toContain(uuid);
  });
});
