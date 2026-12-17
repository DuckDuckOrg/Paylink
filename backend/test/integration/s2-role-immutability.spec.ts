import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s2-account-ledger/src/database/prisma.service';

/**
 * S2-ROLE-01 evidence against a migrated Postgres.
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration
 *
 * The connection user is the migration/owner user; each transaction switches
 * to the scoped application role before exercising the grant boundary.
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;
const FUNCTION = `s2_account.apply_staff_role_change(
  uuid, s2_account."StaffRole", uuid, character varying, character varying
)`;

describeDb('S2-ROLE-01 immutable staff roles on Postgres', () => {
  let prisma: PrismaService;
  const staffIds: string[] = [];
  const auditLabels: string[] = [];

  beforeEach(() => {
    prisma = new PrismaService(config);
  });

  afterEach(async () => {
    // History and staff_user deletes are guarded by design; test cleanup runs
    // as the owner with triggers disabled for this transaction only.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
      await tx.staffRoleChange.deleteMany({ where: { staffId: { in: staffIds } } });
      await tx.auditRecord.deleteMany({ where: { actorLabel: { in: auditLabels } } });
      await tx.staffUser.deleteMany({ where: { staffId: { in: staffIds } } });
    });
    await prisma.$disconnect();
    staffIds.length = 0;
    auditLabels.length = 0;
  });

  async function createStaff(role: 'SUPPORT' | 'ADMIN' = 'SUPPORT') {
    const staff = await prisma.staffUser.create({
      data: {
        email: `role-${randomUUID()}@example.com`,
        fullName: 'Role Integration',
        role,
        accountStatus: 'ACTIVE',
      },
    });
    staffIds.push(staff.staffId);
    return staff;
  }

  async function changeRoleAsApp(
    staffId: string,
    newRole: 'ADMIN' | 'SUPPORT',
    changedByStaffId: string,
    label: string,
  ): Promise<string> {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE "paylink_s2_app"`;
      const rows = await tx.$queryRaw<Array<{ change_id: string }>>`
        SELECT "s2_account"."apply_staff_role_change"(
          ${staffId}::uuid,
          ${newRole}::"s2_account"."StaffRole",
          ${changedByStaffId}::uuid,
          ${label}::varchar(80),
          'integration role change'::varchar(255)
        ) AS change_id
      `;
      return rows[0].change_id;
    });
  }

  it('S2-ROLE-01 - the application role cannot update or delete staff rows', async () => {
    const staff = await createStaff('SUPPORT');

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE "paylink_s2_app"`;
        await tx.$executeRaw`UPDATE "s2_account"."staff_user" SET "role" = 'ADMIN' WHERE "staff_id" = ${staff.staffId}::uuid`;
      }),
    ).rejects.toThrow(/permission denied|insufficient privilege/i);

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE "paylink_s2_app"`;
        await tx.$executeRaw`DELETE FROM "s2_account"."staff_user" WHERE "staff_id" = ${staff.staffId}::uuid`;
      }),
    ).rejects.toThrow(/permission denied|insufficient privilege/i);

    await expect(
      prisma.staffUser.findUniqueOrThrow({ where: { staffId: staff.staffId } }),
    ).resolves.toMatchObject({ role: 'SUPPORT' });
  });

  it('S2-ROLE-01 - app role is not a member of the writer and PUBLIC cannot execute', async () => {
    const [membership] = await prisma.$queryRaw<Array<{ member: boolean }>>`
      SELECT pg_has_role('paylink_s2_app', 'paylink_s2_role_writer', 'MEMBER') AS member
    `;
    const [acl] = await prisma.$queryRaw<Array<{ acl: string | null; app_execute: boolean }>>`
      SELECT p.proacl::text AS acl,
             has_function_privilege('paylink_s2_app', p.oid, 'EXECUTE') AS app_execute
      FROM pg_proc p
      WHERE p.oid = to_regprocedure(${FUNCTION})
    `;

    expect(membership.member).toBe(false);
    expect(acl.app_execute).toBe(true);
    expect(acl.acl ?? '').not.toMatch(/(^|,)=X\//);
  });

  it('S2-ROLE-01 - the definer function appends history, audit and projection together', async () => {
    const staff = await createStaff('SUPPORT');
    const actor = await createStaff('ADMIN');
    const label = `role-it-${Date.now()}`;
    auditLabels.push(label);

    const changeId = await changeRoleAsApp(staff.staffId, 'ADMIN', actor.staffId, label);

    const history = await prisma.staffRoleChange.findUniqueOrThrow({
      where: { changeId },
      include: { audit: true },
    });
    expect(history).toMatchObject({
      staffId: staff.staffId,
      previousRole: 'SUPPORT',
      newRole: 'ADMIN',
      changedByStaffId: actor.staffId,
      reason: 'integration role change',
    });
    expect(history.audit).toMatchObject({
      actorType: 'STAFF',
      actorId: actor.staffId,
      actorLabel: label,
      action: 'ROLE_CHANGED',
      entityType: 'StaffUser',
      entityId: staff.staffId,
    });
    await expect(
      prisma.staffUser.findUniqueOrThrow({ where: { staffId: staff.staffId } }),
    ).resolves.toMatchObject({ role: 'ADMIN' });
  });

  it('S2-ROLE-01 - a failed change rolls back the audit row and the projection', async () => {
    const staff = await createStaff('SUPPORT');
    const label = `role-fail-${Date.now()}`;
    auditLabels.push(label);

    await expect(changeRoleAsApp(staff.staffId, 'ADMIN', randomUUID(), label)).rejects.toThrow();

    await expect(prisma.auditRecord.count({ where: { actorLabel: label } })).resolves.toBe(0);
    await expect(
      prisma.staffUser.findUniqueOrThrow({ where: { staffId: staff.staffId } }),
    ).resolves.toMatchObject({ role: 'SUPPORT' });
    await expect(prisma.staffRoleChange.count({ where: { staffId: staff.staffId } })).resolves.toBe(
      0,
    );
  });

  it('S2-ROLE-01 - an unchanged role is rejected without a history row', async () => {
    const staff = await createStaff('SUPPORT');
    const actor = await createStaff('ADMIN');
    const label = `role-same-${Date.now()}`;
    auditLabels.push(label);

    await expect(changeRoleAsApp(staff.staffId, 'SUPPORT', actor.staffId, label)).rejects.toThrow(
      /already has role/,
    );

    await expect(prisma.staffRoleChange.count({ where: { staffId: staff.staffId } })).resolves.toBe(
      0,
    );
  });

  it('S2-ROLE-01 - the owner cannot update role directly, even with the old GUC set', async () => {
    const staff = await createStaff('SUPPORT');

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL s2_account.role_change = '1'`);
        await tx.$executeRaw`UPDATE "s2_account"."staff_user" SET "role" = 'ADMIN' WHERE "staff_id" = ${staff.staffId}::uuid`;
      }),
    ).rejects.toThrow(/role is immutable/);
  });

  it('S2-ROLE-01 - role history is append-only', async () => {
    const staff = await createStaff('SUPPORT');
    const actor = await createStaff('ADMIN');
    const label = `role-append-${Date.now()}`;
    auditLabels.push(label);
    const changeId = await changeRoleAsApp(staff.staffId, 'ADMIN', actor.staffId, label);

    await expect(
      prisma.staffRoleChange.update({
        where: { changeId },
        data: { reason: 'tampered' },
      }),
    ).rejects.toThrow(/append-only/);
    await expect(prisma.staffRoleChange.delete({ where: { changeId } })).rejects.toThrow(
      /append-only/,
    );
  });
});
