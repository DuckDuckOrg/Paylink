import { Injectable } from '@nestjs/common';
import type { AccountBlock, BlockSubjectType, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  activeBlock,
  expireStaleBlocks,
  lockSubject,
  setAccountStatus,
  subjectWhere,
} from './block-state';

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
  abstract block(input: BlockAccountInput, tx?: Prisma.TransactionClient): Promise<BlockOutcome>;
  abstract unblock(
    input: UnblockAccountInput,
    tx?: Prisma.TransactionClient,
  ): Promise<UnblockOutcome>;
  abstract resolveSubjectType(
    accountId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<BlockSubjectType | null>;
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

  async findActive(
    subjectType: BlockSubjectType,
    subjectId: string,
    at = new Date(),
  ): Promise<AccountBlock | null> {
    const active = await this.prisma.accountBlock.findFirst({
      where: activeBlock(subjectWhere(subjectType, subjectId), at),
      orderBy: { createdAt: 'desc' },
    });
    if (!active) {
      // An expired block is history, not an active block: expire, audit, restore.
      await this.prisma.$transaction((tx) => expireStaleBlocks(tx, subjectType, subjectId, at));
      return null;
    }

    // A second active block keeps the account BLOCKED, but older expired rows
    // still need their one-time expiry audit.
    const expired = await this.prisma.accountBlock.findFirst({
      where: { ...subjectWhere(subjectType, subjectId), active: true, blockedUntil: { lte: at } },
      select: { blockId: true },
    });
    if (expired) {
      await this.prisma.$transaction((tx) => expireStaleBlocks(tx, subjectType, subjectId, at));
    }
    return active;
  }

  block(input: BlockAccountInput, tx?: Prisma.TransactionClient): Promise<BlockOutcome> {
    if (tx) return this.blockIn(tx, input);
    return this.prisma.$transaction((client) => this.blockIn(client, input));
  }

  private async blockIn(
    tx: Prisma.TransactionClient,
    input: BlockAccountInput,
  ): Promise<BlockOutcome> {
    // Serialize concurrent blocks for one account: without this lock two
    // different idempotency keys can both observe "no active block".
    if (!(await lockSubject(tx, input.subjectType, input.subjectId))) {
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
  }

  unblock(input: UnblockAccountInput, tx?: Prisma.TransactionClient): Promise<UnblockOutcome> {
    if (tx) return this.unblockIn(tx, input);
    return this.prisma.$transaction((client) => this.unblockIn(client, input));
  }

  private async unblockIn(
    tx: Prisma.TransactionClient,
    input: UnblockAccountInput,
  ): Promise<UnblockOutcome> {
    // Same owner lock as block and expiry: the status projection and the
    // active-block decision must not interleave with a concurrent block.
    if (!(await lockSubject(tx, input.subjectType, input.subjectId))) {
      return { kind: 'not-found' };
    }
    const active = await tx.accountBlock.findFirst({
      where: activeBlock(subjectWhere(input.subjectType, input.subjectId), new Date()),
      orderBy: { createdAt: 'desc' },
    });
    if (!active) {
      await expireStaleBlocks(tx, input.subjectType, input.subjectId, new Date());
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
  }

  async resolveSubjectType(
    accountId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<BlockSubjectType | null> {
    const client = (tx ?? this.prisma) as Prisma.TransactionClient;
    const customer = await client.customer.findUnique({
      where: { customerId: accountId },
      select: { customerId: true },
    });
    if (customer) return 'CUSTOMER';
    const agent = await client.agent.findUnique({
      where: { agentId: accountId },
      select: { agentId: true },
    });
    return agent ? 'AGENT' : null;
  }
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
