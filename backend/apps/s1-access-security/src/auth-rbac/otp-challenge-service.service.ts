import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { OTP_MAX_ATTEMPTS, OTP_TTL_SECONDS, authAuditRetention } from './auth.constants';
import type { ActorType } from './domain/auth-principal';
import type { OtpChallenge, OtpChannel, OtpPurpose } from './domain/otp-challenge';
import { AuthAuditPort } from './ports/auth-audit-port.port';
import { OtpEventPublisher } from './ports/otp-event-publisher.port';
import { UnitOfWork } from './ports/unit-of-work.port';
import { AuthOtpChallengeRepository } from './repositories/auth-otp-challenge.repository';
import { TokenService } from './token-service.service';
import type { AuthTransaction } from './ports/unit-of-work.port';

export interface StartOtpInput {
  actorId: string;
  purpose: OtpPurpose;
  action?: string | null;
  sessionId?: string | null;
  channel: OtpChannel;
  actorType: ActorType;
  actorLabel: string;
  /** Email (or other address) for async delivery; copied into the outbox event. */
  recipientAddress?: string;
}

export type OtpCheck = 'valid' | 'invalid' | 'expired' | 'consumed' | 'exhausted';

/**
 * Creates and checks single-use OTP challenges.
 *
 * A challenge is stored as a hash, expires after five minutes, dies after five
 * wrong attempts, and only one challenge per actor (or per session and action
 * for step-up) stays open: a new one supersedes the old.
 */
@Injectable()
export class OtpChallengeService {
  constructor(
    private readonly challenges: AuthOtpChallengeRepository,
    private readonly tokens: TokenService,
    private readonly otpEvents: OtpEventPublisher,
    private readonly audit: AuthAuditPort,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  async start(
    input: StartOtpInput,
    now: Date = new Date(),
  ): Promise<{ challenge: OtpChallenge; otp: string }> {
    const otp = this.tokens.generateOtp();
    const challenge: OtpChallenge = {
      challengeId: randomUUID(),
      actorId: input.actorId,
      purpose: input.purpose,
      action: input.action ?? null,
      sessionId: input.sessionId ?? null,
      channel: input.channel,
      otpHash: '',
      expiresAt: new Date(now.getTime() + OTP_TTL_SECONDS * 1000),
      consumedAt: null,
      failedAttempts: 0,
      createdAt: now,
    };
    challenge.otpHash = this.tokens.hashOtp(challenge.challengeId, otp);

    await this.unitOfWork.run(async (transaction) => {
      await this.challenges.supersede(
        {
          actorId: challenge.actorId,
          sessionId: challenge.sessionId,
          action: challenge.action,
        },
        now,
        transaction,
      );
      await this.challenges.create(challenge, transaction);
      await this.otpEvents.publishOtpRequested(
        {
          actorId: challenge.actorId,
          challengeId: challenge.challengeId,
          purpose: challenge.purpose,
          action: challenge.action,
          channel: challenge.channel,
          otp,
          expiresAt: challenge.expiresAt,
          recipientAddress: input.recipientAddress,
        },
        transaction,
      );
      await this.audit.record(
        {
          actorType: input.actorType,
          actorId: challenge.actorId,
          actorLabel: input.actorLabel.slice(0, 80),
          action: `OTP_CHALLENGE_${challenge.purpose}`,
          entityType: 'AUTH_CHALLENGE',
          entityId: challenge.challengeId,
          reason: challenge.action ?? undefined,
          occurredAt: now,
          retentionUntil: authAuditRetention(now),
        },
        transaction,
      );
    });

    return { challenge, otp };
  }

  find(challengeId: string): Promise<OtpChallenge | null> {
    return this.challenges.findById(challengeId);
  }

  findActiveStepUp(
    sessionId: string,
    action: string,
    now: Date = new Date(),
  ): Promise<OtpChallenge | null> {
    return this.challenges.findActive(sessionId, action, now);
  }

  /** Pure check: no write, so the caller decides the transaction that consumes it. */
  check(challenge: OtpChallenge, otp: string, now: Date = new Date()): OtpCheck {
    if (challenge.consumedAt) {
      return 'consumed';
    }
    if (challenge.expiresAt <= now) {
      return 'expired';
    }
    if (challenge.failedAttempts >= OTP_MAX_ATTEMPTS) {
      return 'exhausted';
    }
    return this.tokens.matchesOtp(challenge.challengeId, otp, challenge.otpHash)
      ? 'valid'
      : 'invalid';
  }

  recordFailure(challengeId: string, transaction?: AuthTransaction): Promise<void> {
    return this.challenges.recordFailure(challengeId, transaction);
  }

  consume(challengeId: string, now: Date, transaction?: AuthTransaction): Promise<boolean> {
    return this.challenges.consume(challengeId, now, transaction);
  }
}
