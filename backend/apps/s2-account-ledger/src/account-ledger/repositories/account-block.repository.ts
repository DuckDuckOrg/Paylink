import { Injectable } from '@nestjs/common';
import type { AccountBlock, BlockSubjectType, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface BlockActor {
  staffId: string;
  label: string;
}

export interface BlockAccountInput {
  subjectType: BlockSubjectType;
  subjectId: string;
  reasonCode: string;
  reasonText: string;
  blockedUntil: Date | null;
  actor: BlockActor;
}

export interface UnblockAccountInput {
  subjectType: BlockSubjectType;
  subjectId: string;
  reasonText: string;
  actor: BlockActor;
}

export type BlockOutcome =
  { kind: 'blocked'; block: AccountBlock } | { kind: 'not-found' } | { kind: 'already-blocked' };

export type UnblockOutcome =
  | { kind: 'unblocked'; block: AccountBlock }
  | { kind: 'not-found' }
  | { kind: 'not-blocked'; last: AccountBlock | null };

/** An expired block stops blocking without a worker; the row stays for history. */
const activeBlock = (
  subject: Prisma.AccountBlockWhereInput,
  at: Date,
): Prisma.AccountBlockWhereInput => ({
  ...subject,
  active: true,
  OR: [{ blockedUntil: null }, { blockedUntil: { gt: at } }],
});

/**
 * Repository port. Services depend on this, never on Prisma directly.
 *
 * Blocking is one unit of work: the block row, the account status projection
 * and the audit row commit together, or nothing changes.
 */
export abstract class AccountBlockRepository {
  abstract save(block: AccountBlock): Promise<AccountBlock>;
  abstract findById(id: string): Promise<AccountBlock | null>;
  abstract findMany(args?: Prisma.AccountBlockFindManyArgs): Promise<AccountBlock[]>;
  abstract create(data: Prisma.AccountBlockCreateInput): Promise<AccountBlock>;
  abstract findActive(
    subjectType: BlockSubjectType,
    subjectId: string,
    at?: Date,
  ): Promise<AccountBlock | null>;
  abstract block(input: BlockAccountInput): Promise<BlockOutcome>;
  abstract unblock(input: UnblockAccountInput): Promise<UnblockOutcome>;
}

@Injectable()
export class PrismaAccountBlockRepository extends AccountBlockRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(block: AccountBlock): Promise<AccountBlock> {
    const { blockId, ...data } = block;
    return this.prisma.accountBlock.upsert({
      where: { blockId },
      update: data,
      create: block,
    });
  }

  findById(id: string): Promise<AccountBlock | null> {
    return this.prisma.accountBlock.findUnique({ where: { blockId: id } });
  }
  findMany(args?: Prisma.AccountBlockFindManyArgs): Promise<AccountBlock[]> {
    return this.prisma.accountBlock.findMany(args);
  }

  create(data: Prisma.AccountBlockCreateInput): Promise<AccountBlock> {
    return this.prisma.accountBlock.create({ data });
  }

  findActive(
    subjectType: BlockSubjectType,
    subjectId: string,
    at = new Date(),
  ): Promise<AccountBlock | null> {
    return this.prisma.accountBlock.findFirst({
      where: activeBlock(subjectWhere(subjectType, subjectId), at),
      orderBy: { createdAt: 'desc' },
    });
  }

  block(input: BlockAccountInput): Promise<BlockOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const exists =
        input.subjectType === 'CUSTOMER'
          ? await tx.customer.findUnique({ where: { customerId: input.subjectId } })
          : await tx.agent.findUnique({ where: { agentId: input.subjectId } });
      if (!exists) {
        return { kind: 'not-found' };
      }

      const active = await tx.accountBlock.findFirst({
        where: activeBlock(subjectWhere(input.subjectType, input.subjectId), new Date()),
      });
      if (active) {
        return { kind: 'already-blocked' };
      }

      const audit = await tx.auditRecord.create({
        data: auditRow(input.actor, 'ACCOUNT_BLOCK', input.subjectId, input.reasonText),
      });
      const block = await tx.accountBlock.create({
        data: {
          subjectType: input.subjectType,
          customerId: input.subjectType === 'CUSTOMER' ? input.subjectId : null,
          agentId: input.subjectType === 'AGENT' ? input.subjectId : null,
          reasonCode: input.reasonCode,
          reasonText: input.reasonText,
          blockedUntil: input.blockedUntil,
          createdByStaffId: input.actor.staffId,
          auditId: audit.auditId,
        },
      });
      await setAccountStatus(tx, input.subjectType, input.subjectId, 'BLOCKED');
      return { kind: 'blocked', block };
    });
  }

  unblock(input: UnblockAccountInput): Promise<UnblockOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const active = await tx.accountBlock.findFirst({
        where: activeBlock(subjectWhere(input.subjectType, input.subjectId), new Date()),
        orderBy: { createdAt: 'desc' },
      });
      if (!active) {
        const last = await tx.accountBlock.findFirst({
          where: subjectWhere(input.subjectType, input.subjectId),
          orderBy: { createdAt: 'desc' },
        });
        return last ? { kind: 'not-blocked', last } : { kind: 'not-found' };
      }

      await tx.auditRecord.create({
        data: auditRow(input.actor, 'ACCOUNT_UNBLOCK', active.blockId, input.reasonText),
      });
      const block = await tx.accountBlock.update({
        where: { blockId: active.blockId },
        data: { active: false },
      });
      const stillBlocked = await tx.accountBlock.findFirst({
        where: activeBlock(subjectWhere(input.subjectType, input.subjectId), new Date()),
      });
      if (!stillBlocked) {
        await setAccountStatus(tx, input.subjectType, input.subjectId, 'ACTIVE');
      }
      return { kind: 'unblocked', block };
    });
  }
}

function subjectWhere(
  subjectType: BlockSubjectType,
  subjectId: string,
): Prisma.AccountBlockWhereInput {
  return subjectType === 'CUSTOMER' ? { customerId: subjectId } : { agentId: subjectId };
}

function auditRow(
  actor: BlockActor,
  action: string,
  entityId: string,
  reason: string,
): Prisma.AuditRecordCreateInput {
  const now = new Date();
  return {
    actorType: 'STAFF',
    actorId: actor.staffId,
    actorLabel: actor.label,
    action,
    entityType: 'AccountBlock',
    entityId,
    reason,
    occurredAt: now,
    // Audit is retained seven years; never a TTL.
    retentionUntil: new Date(now.getFullYear() + 7, now.getMonth(), now.getDate()),
  };
}

async function setAccountStatus(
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
