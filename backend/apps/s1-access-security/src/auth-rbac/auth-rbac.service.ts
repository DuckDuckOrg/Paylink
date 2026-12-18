import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  LOGIN_RATE_LIMIT,
  OTP_RATE_LIMIT,
  REFRESH_TOKEN_TTL_SECONDS,
  STEP_UP_RATE_LIMIT,
  authAuditRetention,
} from './auth.constants';
import {
  LoginRequestDto,
  OtpChallengeDto,
  OtpVerifyRequestDto,
  PrincipalDto,
  RefreshTokenRequestDto,
  StepUpChallengeRequestDto,
  StepUpRequestDto,
  StepUpTokenDto,
  TokenPairDto,
} from './dto/auth.dto';
import type { AccountView } from './domain/account-view';
import type { AuthPrincipal } from './domain/auth-principal';
import type { OtpChallenge } from './domain/otp-challenge';
import type { TokenPair } from './domain/token-pair';
import { AccountLookupPort } from './ports/account-lookup-port.port';
import { AuthAuditPort } from './ports/auth-audit-port.port';
import { RateLimiterPort } from './ports/rate-limiter.port';
import { SessionRepository } from './ports/session-repository.port';
import { UnitOfWork } from './ports/unit-of-work.port';
import { OtpChallengeService } from './otp-challenge-service.service';
import { AuthRefreshTokenRepository } from './repositories/auth-refresh-token.repository';
import { StepUpPolicy } from './step-up-policy.service';
import { TokenService } from './token-service.service';

const ANONYMOUS_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

/** Generic message: it never says whether the identity exists. */
const INVALID_CREDENTIALS = 'Invalid credentials.';
const INVALID_OTP = 'Invalid or expired OTP.';

/**
 * The auth contract from FR-29 and requirements 2.3.
 *
 * Better Auth owns identities and sessions; this service owns the challenge,
 * refresh and step-up state in S1's schema, and every state change commits its
 * audit row in the same local transaction.
 */
@Injectable()
export class AuthRbacService {
  constructor(
    private readonly accounts: AccountLookupPort,
    private readonly sessions: SessionRepository,
    private readonly otp: OtpChallengeService,
    private readonly stepUpPolicy: StepUpPolicy,
    private readonly tokens: TokenService,
    private readonly refreshTokens: AuthRefreshTokenRepository,
    private readonly audit: AuthAuditPort,
    private readonly rateLimiter: RateLimiterPort,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  async login(request: LoginRequestDto, now: Date = new Date()): Promise<OtpChallengeDto> {
    const username = request.username.trim().toLowerCase();
    await this.limit(`auth:login:${this.tokens.hashToken(username)}`, LOGIN_RATE_LIMIT);

    const account = await this.accounts.authenticate(username, request.password);
    if (!account) {
      await this.recordAudit({
        actorType: 'SYSTEM',
        actorId: ANONYMOUS_ACTOR_ID,
        actorLabel: 'anonymous',
        action: 'LOGIN_FAILED',
        entityType: 'AUTH_CHALLENGE',
        entityId: username.slice(0, 60),
        reason: 'credentials rejected',
        now,
      });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (account.accountStatus === 'BLOCKED') {
      await this.recordAudit({
        actorType: account.actorType,
        actorId: account.actorId,
        actorLabel: account.email,
        action: 'LOGIN_BLOCKED',
        entityType: 'USER',
        entityId: account.actorId,
        reason: 'account blocked',
        now,
      });
      throw new UnprocessableEntityException('Account is blocked.');
    }

    const { challenge, otp } = await this.otp.start(
      {
        actorId: account.actorId,
        purpose: 'LOGIN',
        channel: account.phone ? 'SMS' : 'PUSH',
        actorType: account.actorType,
        actorLabel: account.email,
        recipientAddress: account.email,
      },
      now,
    );

    return {
      ...this.toOtpChallenge(challenge),
      ...(this.devOtpEnabled() ? { devOtp: otp } : {}),
    };
  }

  /** Development affordance: the OTP is never echoed in production. */
  private devOtpEnabled(): boolean {
    if (process.env.NODE_ENV === 'production') {
      return false;
    }
    const flag = process.env.AUTH_DEV_OTP_ECHO;
    return flag === 'true' || (flag !== 'false' && process.env.NODE_ENV === 'development');
  }

  async verifyOtp(request: OtpVerifyRequestDto, now: Date = new Date()): Promise<TokenPairDto> {
    await this.limit(`auth:otp:${request.challengeId}`, OTP_RATE_LIMIT);

    const challenge = await this.otp.find(request.challengeId);
    if (!challenge || challenge.purpose !== 'LOGIN') {
      throw new UnauthorizedException(INVALID_OTP);
    }

    if (this.otp.check(challenge, request.otp, now) !== 'valid') {
      await this.failOtp(challenge, now);
      throw new UnauthorizedException(INVALID_OTP);
    }

    const account = await this.accounts.getAccount(challenge.actorId);
    if (!account || account.accountStatus !== 'ACTIVE') {
      await this.failOtp(challenge, now);
      throw new UnauthorizedException(INVALID_OTP);
    }

    const issued = await this.sessions.issue(account.actorId);
    const refreshToken = this.tokens.generateRefreshToken();

    try {
      await this.unitOfWork.run(async (transaction) => {
        const consumed = await this.otp.consume(challenge.challengeId, now, transaction);
        if (!consumed) {
          throw new UnauthorizedException(INVALID_OTP);
        }

        await this.refreshTokens.create(
          {
            tokenHash: this.tokens.hashToken(refreshToken),
            familyId: issued.sessionId,
            actorId: account.actorId,
            sessionId: issued.sessionId,
            accessToken: issued.accessToken,
            expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000),
            consumedAt: null,
            revokedAt: null,
            replacedBy: null,
            createdAt: now,
          },
          transaction,
        );

        await this.audit.record(
          this.auditEntry({
            actorType: account.actorType,
            actorId: account.actorId,
            actorLabel: account.email,
            action: 'OTP_VERIFIED',
            entityType: 'SESSION',
            entityId: issued.sessionId,
            now,
          }),
          transaction,
        );
      });
    } catch (error) {
      // Named compensation: never leave a session the caller was not given.
      await this.sessions.revoke(issued.accessToken).catch(() => undefined);
      throw error;
    }

    const pair: TokenPair = {
      accessToken: issued.accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresAt: issued.expiresAt,
      principal: this.principalOf(account, issued.sessionId),
    };

    return this.toTokenPair(pair);
  }

  async refreshToken(
    request: RefreshTokenRequestDto,
    now: Date = new Date(),
  ): Promise<TokenPairDto> {
    const tokenHash = this.tokens.hashToken(request.refreshToken);
    const record = await this.refreshTokens.findByHash(tokenHash);
    if (!record) {
      throw new UnauthorizedException('Invalid refresh token.');
    }

    if (record.consumedAt) {
      // Reuse means the token leaked: kill the session and the whole family.
      const accessTokens = await this.unitOfWork.run((transaction) =>
        this.refreshTokens.revokeFamily(record.familyId, now, transaction),
      );
      for (const accessToken of new Set([...accessTokens, record.accessToken])) {
        await this.sessions.revoke(accessToken).catch(() => undefined);
      }
      throw new UnauthorizedException('Refresh token already used.');
    }

    if (record.revokedAt) {
      throw new ForbiddenException('Session revoked.');
    }

    if (record.expiresAt <= now) {
      throw new UnauthorizedException('Refresh token expired.');
    }

    const account = await this.accounts.getAccount(record.actorId);
    if (!account || account.accountStatus === 'BLOCKED') {
      await this.unitOfWork.run((transaction) =>
        this.refreshTokens.revokeForSession(record.sessionId, now, transaction),
      );
      await this.sessions.revoke(record.accessToken).catch(() => undefined);
      throw new ForbiddenException('Session revoked.');
    }

    const issued = await this.sessions.rotate(record.actorId, record.accessToken);
    const nextRefreshToken = this.tokens.generateRefreshToken();

    try {
      await this.unitOfWork.run(async (transaction) => {
        const consumed = await this.refreshTokens.consume(
          tokenHash,
          this.tokens.hashToken(nextRefreshToken),
          now,
          transaction,
        );
        if (!consumed) {
          throw new UnauthorizedException('Refresh token already used.');
        }

        await this.refreshTokens.create(
          {
            tokenHash: this.tokens.hashToken(nextRefreshToken),
            familyId: record.familyId,
            actorId: record.actorId,
            sessionId: issued.sessionId,
            accessToken: issued.accessToken,
            expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000),
            consumedAt: null,
            revokedAt: null,
            replacedBy: null,
            createdAt: now,
          },
          transaction,
        );

        await this.audit.record(
          this.auditEntry({
            actorType: account.actorType,
            actorId: account.actorId,
            actorLabel: account.email,
            action: 'TOKEN_REFRESHED',
            entityType: 'SESSION',
            entityId: issued.sessionId,
            now,
          }),
          transaction,
        );
      });
    } catch (error) {
      await this.sessions.revoke(issued.accessToken).catch(() => undefined);
      throw error;
    }

    return this.toTokenPair({
      accessToken: issued.accessToken,
      refreshToken: nextRefreshToken,
      tokenType: 'Bearer',
      expiresAt: issued.expiresAt,
      principal: this.principalOf(account, issued.sessionId),
    });
  }

  /** Idempotent: deleting an already-deleted session and its family is a no-op. */
  async logout(
    accessToken: string,
    principal: AuthPrincipal,
    now: Date = new Date(),
  ): Promise<void> {
    await this.sessions.revoke(accessToken).catch((error: unknown) => {
      const message =
        error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (
        message.includes('not found') ||
        message.includes('no session') ||
        message.includes('invalid')
      )
        return;
      throw error;
    });

    await this.unitOfWork.run(async (transaction) => {
      await this.refreshTokens.revokeForSession(principal.sessionId, now, transaction);
      await this.audit.record(
        this.auditEntry({
          actorType: principal.actorType,
          actorId: principal.actorId,
          actorLabel: principal.actorId,
          action: 'LOGOUT',
          entityType: 'SESSION',
          entityId: principal.sessionId,
          now,
        }),
        transaction,
      );
    });
  }

  async stepUpChallenge(
    request: StepUpChallengeRequestDto,
    principal: AuthPrincipal,
    now: Date = new Date(),
  ): Promise<OtpChallengeDto> {
    await this.limit(`auth:step-up:${principal.sessionId}`, STEP_UP_RATE_LIMIT);

    const account = await this.accounts.getAccount(principal.actorId);
    if (!account || account.accountStatus !== 'ACTIVE') {
      throw new UnauthorizedException('No active identity for this session.');
    }

    const { challenge, otp } = await this.otp.start(
      {
        actorId: principal.actorId,
        purpose: 'STEP_UP',
        action: request.action,
        sessionId: principal.sessionId,
        channel: account.phone ? 'SMS' : 'PUSH',
        actorType: principal.actorType,
        actorLabel: account.email,
        recipientAddress: account.email,
      },
      now,
    );

    return {
      ...this.toOtpChallenge(challenge),
      ...(this.devOtpEnabled() ? { devOtp: otp } : {}),
    };
  }

  async stepUp(
    request: StepUpRequestDto,
    principal: AuthPrincipal,
    now: Date = new Date(),
  ): Promise<StepUpTokenDto> {
    await this.limit(`auth:step-up:verify:${principal.sessionId}`, OTP_RATE_LIMIT);

    const challenge = await this.otp.findActiveStepUp(principal.sessionId, request.action, now);
    if (!challenge) {
      throw new UnauthorizedException(INVALID_OTP);
    }

    if (this.otp.check(challenge, request.otp, now) !== 'valid') {
      await this.failOtp(challenge, now);
      throw new UnauthorizedException(INVALID_OTP);
    }

    const issued = await this.unitOfWork.run(async (transaction) => {
      const consumed = await this.otp.consume(challenge.challengeId, now, transaction);
      if (!consumed) {
        throw new UnauthorizedException(INVALID_OTP);
      }
      await this.stepUpPolicy.revokeOpen(
        principal.actorId,
        principal.sessionId,
        request.action,
        now,
        transaction,
      );

      const token = await this.stepUpPolicy.issue(principal, request.action, now, transaction);
      await this.audit.record(
        this.auditEntry({
          actorType: principal.actorType,
          actorId: principal.actorId,
          actorLabel: principal.actorId,
          action: 'STEP_UP_VERIFIED',
          entityType: 'STEP_UP_TOKEN',
          entityId: challenge.challengeId,
          reason: request.action,
          now,
        }),
        transaction,
      );
      return token;
    });

    return {
      stepUpToken: issued.token,
      action: issued.action,
      expiresAt: issued.expiresAt.toISOString(),
    };
  }

  me(principal: AuthPrincipal): PrincipalDto {
    return {
      actorId: principal.actorId,
      actorType: principal.actorType,
      role: principal.role,
      accountStatus: principal.accountStatus ?? 'ACTIVE',
      sessionId: principal.sessionId,
    };
  }

  async verifyStepUpToken(
    input: { token: string; action: string; actorId: string; sessionId: string },
    now: Date = new Date(),
  ): Promise<{ valid: true; actorId: string; sessionId: string; action: string }> {
    const record = await this.stepUpPolicy.verify(
      input.token,
      input.action,
      {
        actorId: input.actorId,
        sessionId: input.sessionId,
      },
      now,
    );
    return {
      valid: true,
      actorId: record.actorId,
      sessionId: record.sessionId,
      action: record.action,
    };
  }

  private async failOtp(challenge: OtpChallenge, now: Date): Promise<void> {
    const account = await this.accounts.getAccount(challenge.actorId);

    await this.unitOfWork.run(async (transaction) => {
      await this.otp.recordFailure(challenge.challengeId, transaction);
      await this.audit.record(
        this.auditEntry({
          actorType: account?.actorType ?? 'SYSTEM',
          actorId: account?.actorId ?? ANONYMOUS_ACTOR_ID,
          actorLabel: account?.email ?? 'anonymous',
          action: 'OTP_FAILED',
          entityType: 'AUTH_CHALLENGE',
          entityId: challenge.challengeId,
          reason: challenge.purpose,
          now,
        }),
        transaction,
      );
    });
  }

  private async limit(key: string, rule: { limit: number; windowSeconds: number }): Promise<void> {
    let allowed: boolean;
    try {
      allowed = await this.rateLimiter.allow(key, rule.limit, rule.windowSeconds);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new HttpException(
        {
          type: 'urn:paylink:problem:dependency-unavailable',
          title: 'Rate limiter unavailable',
          status: HttpStatus.SERVICE_UNAVAILABLE,
          code: 'DEPENDENCY_UNAVAILABLE',
          detail: 'Authentication rate limiter is temporarily unavailable.',
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (!allowed) {
      throw new HttpException(
        {
          type: 'urn:paylink:problem:rate-limited',
          title: 'Too many requests',
          status: HttpStatus.TOO_MANY_REQUESTS,
          code: 'RATE_LIMITED',
          detail: 'Too many requests.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async recordAudit(input: {
    actorType: AuthPrincipal['actorType'];
    actorId: string;
    actorLabel: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string;
    now: Date;
  }): Promise<void> {
    await this.audit.record(this.auditEntry(input));
  }

  private auditEntry(input: {
    actorType: AuthPrincipal['actorType'];
    actorId: string;
    actorLabel: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string;
    now: Date;
  }) {
    return {
      actorType: input.actorType,
      actorId: input.actorId,
      actorLabel: input.actorLabel.slice(0, 80),
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId.slice(0, 60),
      reason: input.reason?.slice(0, 255),
      occurredAt: input.now,
      retentionUntil: authAuditRetention(input.now),
    };
  }

  private principalOf(account: AccountView, sessionId: string): AuthPrincipal {
    return {
      actorId: account.actorId,
      actorType: account.actorType,
      role: account.role,
      sessionId,
      accountStatus: account.accountStatus,
    };
  }

  private toOtpChallenge(challenge: OtpChallenge): OtpChallengeDto {
    return {
      challengeId: challenge.challengeId,
      expiresAt: challenge.expiresAt.toISOString(),
      purpose: challenge.purpose,
      channel: challenge.channel,
    };
  }

  private toTokenPair(pair: TokenPair): TokenPairDto {
    return {
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      tokenType: pair.tokenType,
      expiresAt: pair.expiresAt.toISOString(),
      principal: {
        actorId: pair.principal.actorId,
        actorType: pair.principal.actorType,
        role: pair.principal.role,
        accountStatus: pair.principal.accountStatus ?? 'ACTIVE',
        sessionId: pair.principal.sessionId,
      },
    };
  }
}
