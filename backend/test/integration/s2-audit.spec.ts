import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaAuditRecordRepository } from '../../apps/s2-account-ledger/src/audit-trail/repositories/audit-record.repository';

/**
 * S2-4 evidence against a migrated Postgres.
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;
describeDb('S2-4 audit on Postgres', () => {
  it('S2-AUDIT-01 - search pages newest first with an audit-id cursor', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaAuditRecordRepository(prisma);
    const actorId = randomUUID();
    const base = new Date('2026-12-01T00:00:00Z');

    try {
      for (let index = 0; index < 3; index += 1) {
        await repository.append({
          auditId: randomUUID(),
          actorType: 'STAFF',
          actorId,
          actorLabel: 'auditor',
          action: `ACTION_${index}`,
          entityType: 'Customer',
          entityId: randomUUID(),
          paymentRef: null,
          reason: null,
          occurredAt: new Date(base.getTime() + index * 60_000),
          retentionUntil: new Date('2033-12-01T00:00:00Z'),
        });
      }

      const first = await repository.search({ actorId, limit: 2 });
      expect(first).toHaveLength(2);
      expect(first[0].action).toBe('ACTION_2');

      const second = await repository.search({
        actorId,
        limit: 2,
        cursor: first[1].auditId,
      });
      expect(second).toHaveLength(1);
      expect(second[0].action).toBe('ACTION_0');
    } finally {
      await prisma.auditRecord.deleteMany({ where: { actorId } });
      await prisma.$disconnect();
    }
  });
});
