import { Injectable } from '@nestjs/common';
import type { AuthRefreshToken as RefreshTokenRow } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

export interface RefreshTokenRecord {
  tokenHash: string;
  /** Shared by every rotation of one login; reuse detection revokes the family. */
  familyId: string;
  actorId: string;
  sessionId: string;
  accessToken: string;
  expiresAt: Date;
  consumedAt: Date | null;
  revokedAt: Date | null;
  replacedBy: string | null;
  createdAt: Date;
}

const toRecord = (row: RefreshTokenRow): RefreshTokenRecord => ({
  tokenHash: row.tokenHash,
  familyId: row.familyId,
  actorId: row.actorId,
  sessionId: row.sessionId,
  accessToken: row.accessToken,
  expiresAt: row.expiresAt,
  consumedAt: row.consumedAt,
  revokedAt: row.revokedAt,
  replacedBy: row.replacedBy,
  createdAt: row.createdAt,
});

/** Single-use refresh grants. Only this repository touches the table. */
export abstract class AuthRefreshTokenRepository {
  abstract create(record: RefreshTokenRecord, transaction?: AuthTransaction): Promise<void>;
  abstract findByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /** Compare-and-set: true for exactly one caller. */
  abstract consume(
    tokenHash: string,
    replacedBy: string,
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<boolean>;
  /** Revokes one token family and returns the access tokens to revoke. */
  abstract revokeFamily(
    familyId: string,
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<string[]>;
  /** Revokes every family that the session belongs to and returns its access tokens. */
  abstract revokeForSession(
    sessionId: string,
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<string[]>;
}

@Injectable()
export class PrismaAuthRefreshTokenRepository extends AuthRefreshTokenRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(record: RefreshTokenRecord, transaction?: AuthTransaction): Promise<void> {
    await clientFor(this.prisma, transaction).authRefreshToken.create({ data: record });
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const row = await this.prisma.authRefreshToken.findUnique({ where: { tokenHash } });
    return row ? toRecord(row) : null;
  }

  async consume(
    tokenHash: string,
    replacedBy: string,
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<boolean> {
    const result = await clientFor(this.prisma, transaction).authRefreshToken.updateMany({
      where: { tokenHash, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now, replacedBy },
    });
    return result.count === 1;
  }

  async revokeFamily(
    familyId: string,
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<string[]> {
    const client = clientFor(this.prisma, transaction);
    const rows = await client.authRefreshToken.findMany({
      where: { familyId, revokedAt: null },
      select: { accessToken: true },
    });
    await client.authRefreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    return [...new Set(rows.map((row) => row.accessToken))];
  }

  async revokeForSession(
    sessionId: string,
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<string[]> {
    const client = clientFor(this.prisma, transaction);
    const current = await client.authRefreshToken.findMany({
      where: { sessionId, revokedAt: null },
      select: { familyId: true },
    });
    const familyIds = [...new Set(current.map((row) => row.familyId))];
    if (familyIds.length === 0) {
      return [];
    }

    const rows = await client.authRefreshToken.findMany({
      where: { familyId: { in: familyIds }, revokedAt: null },
      select: { accessToken: true },
    });
    await client.authRefreshToken.updateMany({
      where: { familyId: { in: familyIds }, revokedAt: null },
      data: { revokedAt: now },
    });
    return [...new Set(rows.map((row) => row.accessToken))];
  }
}
