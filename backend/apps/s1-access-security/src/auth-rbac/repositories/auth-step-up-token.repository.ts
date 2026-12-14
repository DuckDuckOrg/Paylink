import { Injectable } from '@nestjs/common';
import type { AuthStepUpToken as StepUpTokenRow } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

export interface StepUpTokenRecord {
  tokenHash: string;
  actorId: string;
  sessionId: string;
  action: string;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
}

const toRecord = (row: StepUpTokenRow): StepUpTokenRecord => ({
  tokenHash: row.tokenHash,
  actorId: row.actorId,
  sessionId: row.sessionId,
  action: row.action,
  expiresAt: row.expiresAt,
  consumedAt: row.consumedAt,
  createdAt: row.createdAt,
});

/** Single-use step-up grants. Only this repository touches the table. */
export abstract class AuthStepUpTokenRepository {
  abstract create(record: StepUpTokenRecord, transaction?: AuthTransaction): Promise<void>;
  abstract findByHash(tokenHash: string): Promise<StepUpTokenRecord | null>;
  /** Compare-and-set: true for exactly one caller. */
  abstract consume(tokenHash: string, now: Date, transaction?: AuthTransaction): Promise<boolean>;
  abstract revokeOpen(
    actorId: string,
    sessionId: string,
    action: string,
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<void>;
}

@Injectable()
export class PrismaAuthStepUpTokenRepository extends AuthStepUpTokenRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(record: StepUpTokenRecord, transaction?: AuthTransaction): Promise<void> {
    await clientFor(this.prisma, transaction).authStepUpToken.create({ data: record });
  }

  async findByHash(tokenHash: string): Promise<StepUpTokenRecord | null> {
    const row = await this.prisma.authStepUpToken.findUnique({ where: { tokenHash } });
    return row ? toRecord(row) : null;
  }

  async consume(tokenHash: string, now: Date, transaction?: AuthTransaction): Promise<boolean> {
    const result = await clientFor(this.prisma, transaction).authStepUpToken.updateMany({
      where: { tokenHash, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    return result.count === 1;
  }

  async revokeOpen(
    actorId: string,
    sessionId: string,
    action: string,
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<void> {
    await clientFor(this.prisma, transaction).authStepUpToken.updateMany({
      where: { actorId, sessionId, action, consumedAt: null },
      data: { consumedAt: now },
    });
  }
}
