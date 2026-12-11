import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { BlockSubjectType } from '@prisma/client';
import { AccountBlockRepository, BlockActor } from './repositories/account-block.repository';

export interface AccountBlockView {
  blockId: string;
  active: boolean;
  blockedUntil: string | null;
}

export interface BlockAccountCommand {
  subjectType: BlockSubjectType;
  reasonCode: string;
  reasonText: string;
  blockedUntil?: string | null;
}

/**
 * Manual blocks belong to S2. S4 owns velocity blocks; a payment checks both.
 * The caller supplies the authenticated support actor.
 */
@Injectable()
export class AccountBlockService {
  constructor(private readonly blocks: AccountBlockRepository) {}

  async block(
    accountId: string,
    command: BlockAccountCommand,
    actor: BlockActor,
  ): Promise<AccountBlockView> {
    const outcome = await this.blocks.block({
      subjectType: command.subjectType,
      subjectId: accountId,
      reasonCode: command.reasonCode,
      reasonText: command.reasonText,
      blockedUntil: command.blockedUntil ? new Date(command.blockedUntil) : null,
      actor,
    });

    if (outcome.kind === 'not-found') {
      throw new NotFoundException(`account ${accountId} does not exist`);
    }
    if (outcome.kind === 'already-blocked') {
      throw new ConflictException(`account ${accountId} is already blocked`);
    }
    return this.view(outcome.block);
  }

  async unblock(
    accountId: string,
    subjectType: BlockSubjectType,
    reasonText: string,
    actor: BlockActor,
  ): Promise<AccountBlockView> {
    const outcome = await this.blocks.unblock({
      subjectType,
      subjectId: accountId,
      reasonText,
      actor,
    });

    if (outcome.kind === 'not-found') {
      throw new NotFoundException(`account ${accountId} has no block record`);
    }
    if (outcome.kind === 'not-blocked') {
      // Idempotent: a repeated unblock returns the last block, already inactive.
      return { blockId: outcome.last!.blockId, active: false, blockedUntil: null };
    }
    return this.view(outcome.block);
  }

  async isBlocked(
    subjectType: BlockSubjectType,
    accountId: string,
    at = new Date(),
  ): Promise<boolean> {
    return (await this.blocks.findActive(subjectType, accountId, at)) !== null;
  }

  private view(block: {
    blockId: string;
    active: boolean;
    blockedUntil: Date | null;
  }): AccountBlockView {
    return {
      blockId: block.blockId,
      active: block.active,
      blockedUntil: block.blockedUntil?.toISOString() ?? null,
    };
  }
}
