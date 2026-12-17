import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jest } from '@jest/globals';
import { PrismaStaffRoleRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-staff-role.repository';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../..');
const migration = join(
  root,
  'apps/s2-account-ledger/prisma/migrations/20261217000001_s2_immutable_roles/migration.sql',
);

interface HistoryRow {
  changeId: string;
  staffId: string;
  previousRole: string;
  newRole: string;
  changedByStaffId: string;
  reason: string;
  occurredAt: Date;
  auditId: string;
}

interface AuditRow {
  actorType: string;
  actorId: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  retentionUntil: Date;
}

function fakeDatabase(options: { failAfterAudit?: boolean } = {}) {
  const history: HistoryRow[] = [];
  const audit: AuditRow[] = [];
  let projection = 'SUPPORT';

  const tx = {
    $executeRaw: jest.fn(async (strings: TemplateStringsArray) => {
      if (!strings.join('').includes('SET LOCAL ROLE "paylink_s2_role_writer"')) {
        throw new Error('role change must run on the scoped database role');
      }
      return 0;
    }),
    $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      if (!strings.join('').includes('apply_staff_role_change')) {
        throw new Error('role change must run through the definer function');
      }
      const [staffId, newRole, changedByStaffId, actorLabel, reason] = values as [
        string,
        string,
        string,
        string,
        string,
      ];
      const previousRole = projection;
      const auditId = `audit-${audit.length + 1}`;
      audit.push({
        actorType: 'STAFF',
        actorId: changedByStaffId,
        actorLabel,
        action: 'ROLE_CHANGED',
        entityType: 'StaffUser',
        entityId: staffId,
        reason,
        retentionUntil: new Date('2033-12-17T00:00:00.000Z'),
      });
      if (options.failAfterAudit) {
        throw new Error('history write failed');
      }
      const changeId = `change-${history.length + 1}`;
      history.push({
        changeId,
        staffId,
        previousRole,
        newRole,
        changedByStaffId,
        reason,
        occurredAt: new Date('2026-12-17T00:00:00.000Z'),
        auditId,
      });
      projection = newRole;
      return [{ change_id: changeId }];
    }),
    staffUser: {
      findUnique: jest.fn(async () => ({ staffId: 's-1', role: projection })),
      update: jest.fn(async () => {
        throw new Error('role column is immutable');
      }),
    },
    staffRoleChange: {
      findMany: jest.fn(async (args: { where: { staffId: string } }) =>
        history.filter((row) => row.staffId === args.where.staffId),
      ),
    },
  };

  const prisma = {
    ...tx,
    $transaction: jest.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => {
      const historyBefore = [...history];
      const auditBefore = [...audit];
      const projectionBefore = projection;
      try {
        return await callback(tx);
      } catch (error) {
        history.length = 0;
        history.push(...historyBefore);
        audit.length = 0;
        audit.push(...auditBefore);
        projection = projectionBefore;
        throw error;
      }
    }),
  };

  return { prisma, tx, history, audit, projection: () => projection };
}

const change = {
  staffId: 's-1',
  newRole: 'ADMIN' as const,
  changedByStaffId: 's-2',
  actorLabel: 'support@example.com',
  reason: 'promotion approved',
};

describe('S2-ROLE-01 - immutable staff role assignment', () => {
  it('S2-ROLE-01 - rejects a direct role update from the application role', () => {
    const sql = readFileSync(migration, 'utf8');

    expect(sql).toContain('CREATE ROLE paylink_s2_app NOLOGIN');
    expect(sql).toContain('CREATE ROLE paylink_s2_role_writer NOLOGIN');
    expect(sql).toContain('REVOKE ALL ON "s2_account"."staff_user" FROM paylink_s2_app');
    expect(sql).toContain('GRANT SELECT ("role") ON "s2_account"."staff_user" TO paylink_s2_app');
    expect(sql).not.toMatch(/GRANT\s+(UPDATE|DELETE)[^;]*paylink_s2_app/i);
    expect(sql).toContain('BEFORE UPDATE OF "role" OR DELETE ON "s2_account"."staff_user"');
    expect(sql).toContain('BEFORE UPDATE OR DELETE ON "s2_account"."staff_role_change"');
  });

  it('S2-ROLE-01 - appends history and updates the projection on the scoped role', async () => {
    const db = fakeDatabase();
    const repository = new PrismaStaffRoleRepository(db.prisma as never);

    await expect(repository.changeRole(change)).resolves.toEqual({ changeId: 'change-1' });

    expect(db.tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(db.tx.staffUser.update).not.toHaveBeenCalled();
    expect(db.history).toHaveLength(1);
    expect(db.history[0]).toMatchObject({
      staffId: 's-1',
      previousRole: 'SUPPORT',
      newRole: 'ADMIN',
      changedByStaffId: 's-2',
      reason: 'promotion approved',
      auditId: 'audit-1',
    });
    expect(db.projection()).toBe('ADMIN');
  });

  it('S2-ROLE-01 - writes ROLE_CHANGED audit in the same transaction', async () => {
    const db = fakeDatabase();
    const repository = new PrismaStaffRoleRepository(db.prisma as never);

    await repository.changeRole(change);

    expect(db.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(db.audit).toHaveLength(1);
    expect(db.audit[0]).toMatchObject({
      actorType: 'STAFF',
      actorId: 's-2',
      actorLabel: 'support@example.com',
      action: 'ROLE_CHANGED',
      entityType: 'StaffUser',
      entityId: 's-1',
      reason: 'promotion approved',
    });
    expect(db.history[0].auditId).toBe('audit-1');
    expect(db.audit[0].retentionUntil.getUTCFullYear()).toBe(2033);
  });

  it('S2-ROLE-01 - rolls back history and projection when the audit write fails', async () => {
    const db = fakeDatabase({ failAfterAudit: true });
    const repository = new PrismaStaffRoleRepository(db.prisma as never);

    await expect(repository.changeRole(change)).rejects.toThrow('history write failed');
    expect(db.history).toHaveLength(0);
    expect(db.audit).toHaveLength(0);
    expect(db.projection()).toBe('SUPPORT');
  });

  it('S2-ROLE-01 - reads the append-only history and current projection', async () => {
    const db = fakeDatabase();
    const repository = new PrismaStaffRoleRepository(db.prisma as never);
    await repository.changeRole(change);

    const history = await repository.history('s-1');
    const currentRole = await repository.currentRole('s-1');

    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ previousRole: 'SUPPORT', newRole: 'ADMIN' });
    expect(currentRole).toBe('ADMIN');
    expect(db.tx.staffRoleChange.findMany).toHaveBeenCalledWith({
      where: { staffId: 's-1' },
      orderBy: { occurredAt: 'desc' },
    });
  });
});
