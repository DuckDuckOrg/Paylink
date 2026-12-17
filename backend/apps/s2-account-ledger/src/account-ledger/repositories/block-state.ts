import { randomUUID } from 'node:crypto';
import type { BlockSubjectType, Prisma } from '@prisma/client';

/** Conventional system principal (same nil UUID used by S4's velocity blocks). */
export const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

const AUDIT_RETENTION_DAYS = 7 * 365;

export function subjectWhere(
  subjectType: BlockSubjectType,
  subjectId: string,
): Prisma.AccountBlockWhereInput {
  return subjectType === 'CUSTOMER' ? { customerId: subjectId } : { agentId: subjectId };
}

/** An expired block stops blocking without a worker; the row stays for history. */
export function activeBlock(
  subject: Prisma.AccountBlockWhereInput,
  at: Date,
): Prisma.AccountBlockWhereInput {
  return {
    ...subject,
    active: true,
    OR: [{ blockedUntil: null }, { blockedUntil: { gt: at } }],
  };
}

export async function setAccountStatus(
  tx: Prisma.TransactionClient,
  subjectType: BlockSubjectType,
  subjectId: string,
  status: 'ACTIVE' | 'BLOCKED',
): Promise<void> {
  if (subjectType === 'CUSTOMER') {
    await tx.customer.update({ where: { customerId: subjectId }, data: { accountStatus: status } });
  } else {
    await tx.agent.update({ where: { agentId: subjectId }, data: { accountStatus: status } });
  }
}

/** Locks the owner row so block creation, expiry and status projection serialize. */
export async function lockSubject(
  tx: Prisma.TransactionClient,
  subjectType: BlockSubjectType,
  subjectId: string,
): Promise<boolean> {
  const rows =
    subjectType === 'CUSTOMER'
      ? await tx.$queryRaw<Array<{ customer_id: string }>>`
          SELECT "customer_id" FROM "s2_account"."customer"
          WHERE "customer_id" = ${subjectId}::uuid FOR UPDATE
        `
      : await tx.$queryRaw<Array<{ agent_id: string }>>`
          SELECT "agent_id" FROM "s2_account"."agent"
          WHERE "agent_id" = ${subjectId}::uuid FOR UPDATE
        `;
  return rows.length > 0;
}

/**
 * The single expiry path. Deactivates blocks whose blockedUntil passed, writes
 * one SYSTEM audit row, and clears BLOCKED only when no active block remains.
 * Must run inside a transaction so audit, block rows and status commit together.
 */
export async function expireStaleBlocks(
  tx: Prisma.TransactionClient,
  subjectType: BlockSubjectType,
  subjectId: string,
  at = new Date(),
): Promise<boolean> {
  const expired = await tx.accountBlock.findMany({
    where: { ...subjectWhere(subjectType, subjectId), active: true, blockedUntil: { lte: at } },
    select: { blockId: true },
  });
  if (expired.length === 0) return false;

  // Two concurrent callers both see the expired row; the lock makes the second
  // re-read after the first commits, so only one writes the audit row.
  if (!(await lockSubject(tx, subjectType, subjectId))) return false;

  const stillExpired = await tx.accountBlock.findMany({
    where: { ...subjectWhere(subjectType, subjectId), active: true, blockedUntil: { lte: at } },
    select: { blockId: true },
  });
  if (stillExpired.length === 0) return false;

  await tx.accountBlock.updateMany({
    where: { blockId: { in: stillExpired.map((block) => block.blockId) } },
    data: { active: false },
  });

  const retentionUntil = new Date(at);
  retentionUntil.setUTCDate(retentionUntil.getUTCDate() + AUDIT_RETENTION_DAYS);
  await tx.auditRecord.create({
    data: {
      auditId: randomUUID(),
      actorType: 'SYSTEM',
      actorId: SYSTEM_ACTOR_ID,
      actorLabel: 'system:block-expiry',
      action: 'ACCOUNT_BLOCK_EXPIRED',
      entityType: 'AccountBlock',
      entityId: subjectId,
      reason: `blockedUntil elapsed; expired ${stillExpired.length} block(s)`,
      occurredAt: at,
      retentionUntil,
    },
  });

  const active = await tx.accountBlock.findFirst({
    where: activeBlock(subjectWhere(subjectType, subjectId), at),
    select: { blockId: true },
  });
  if (!active) {
    await setAccountStatus(tx, subjectType, subjectId, 'ACTIVE');
  }
  return true;
}
