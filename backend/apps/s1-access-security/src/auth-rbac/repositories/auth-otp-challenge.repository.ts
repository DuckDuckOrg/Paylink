import { Injectable } from '@nestjs/common';
import type { AuthOtpChallenge as OtpChallengeRow } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { OtpChallenge } from '../entities/otp-challenge.entity';
import type { AuthTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

const toEntity = (row: OtpChallengeRow): OtpChallenge => ({
  challengeId: row.challengeId,
  actorId: row.actorId,
  purpose: row.purpose,
  action: row.action,
  sessionId: row.sessionId,
  channel: row.channel,
  otpHash: row.otpHash,
  expiresAt: row.expiresAt,
  consumedAt: row.consumedAt,
  failedAttempts: row.failedAttempts,
  createdAt: row.createdAt,
});

/** OTP challenge state. Only this repository touches the table. */
export abstract class AuthOtpChallengeRepository {
  abstract create(challenge: OtpChallenge, transaction?: AuthTransaction): Promise<void>;
  abstract findById(challengeId: string): Promise<OtpChallenge | null>;
  abstract findActive(sessionId: string, action: string, now: Date): Promise<OtpChallenge | null>;
  abstract supersede(
    scope: { actorId: string; sessionId: string | null; action: string | null },
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<void>;
  abstract recordFailure(challengeId: string, transaction?: AuthTransaction): Promise<void>;
  abstract consume(challengeId: string, now: Date, transaction?: AuthTransaction): Promise<boolean>;
}

@Injectable()
export class PrismaAuthOtpChallengeRepository extends AuthOtpChallengeRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(challenge: OtpChallenge, transaction?: AuthTransaction): Promise<void> {
    await clientFor(this.prisma, transaction).authOtpChallenge.create({
      data: {
        challengeId: challenge.challengeId,
        actorId: challenge.actorId,
        purpose: challenge.purpose,
        action: challenge.action,
        sessionId: challenge.sessionId,
        otpHash: challenge.otpHash,
        channel: challenge.channel,
        expiresAt: challenge.expiresAt,
        failedAttempts: challenge.failedAttempts,
        createdAt: challenge.createdAt,
      },
    });
  }

  async findById(challengeId: string): Promise<OtpChallenge | null> {
    const row = await this.prisma.authOtpChallenge.findUnique({ where: { challengeId } });
    return row ? toEntity(row) : null;
  }

  async findActive(sessionId: string, action: string, now: Date): Promise<OtpChallenge | null> {
    const row = await this.prisma.authOtpChallenge.findFirst({
      where: {
        sessionId,
        action,
        purpose: 'STEP_UP',
        consumedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
    return row ? toEntity(row) : null;
  }

  async supersede(
    scope: { actorId: string; sessionId: string | null; action: string | null },
    now: Date,
    transaction?: AuthTransaction,
  ): Promise<void> {
    await clientFor(this.prisma, transaction).authOtpChallenge.updateMany({
      where: {
        actorId: scope.actorId,
        sessionId: scope.sessionId,
        action: scope.action,
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
  }

  async recordFailure(challengeId: string, transaction?: AuthTransaction): Promise<void> {
    await clientFor(this.prisma, transaction).authOtpChallenge.updateMany({
      where: { challengeId, consumedAt: null, failedAttempts: { lt: 5 } },
      data: { failedAttempts: { increment: 1 } },
    });
  }

  async consume(challengeId: string, now: Date, transaction?: AuthTransaction): Promise<boolean> {
    const result = await clientFor(this.prisma, transaction).authOtpChallenge.updateMany({
      where: { challengeId, consumedAt: null, failedAttempts: { lt: 5 } },
      data: { consumedAt: now },
    });
    return result.count === 1;
  }
}
