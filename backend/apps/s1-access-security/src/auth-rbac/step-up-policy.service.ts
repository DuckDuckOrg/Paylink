import { Injectable } from '@nestjs/common';
import { STEP_UP_ACTIONS } from '@paylink/platform';
import { STEP_UP_TOKEN_TTL_SECONDS } from './auth.constants';
import type { AuthPrincipal } from './entities/auth-principal.entity';
import { StepUpToken } from './entities/step-up-token.entity';
import type { AuthTransaction } from './ports/unit-of-work.port';
import { AuthStepUpTokenRepository } from './repositories/auth-step-up-token.repository';
import { TokenService } from './token-service.service';

/**
 * Step-up grants: one actor, one session, one action, five minutes, single use.
 * A missing, expired, replayed or action-mismatched token is always rejected.
 */
@Injectable()
export class StepUpPolicy {
  constructor(
    private readonly tokens: TokenService,
    private readonly stepUpTokens: AuthStepUpTokenRepository,
  ) {}

  requiresStepUp(action: string): boolean {
    return (STEP_UP_ACTIONS as readonly string[]).includes(action);
  }

  async issue(
    principal: AuthPrincipal,
    action: string,
    now: Date = new Date(),
    transaction?: AuthTransaction,
  ): Promise<StepUpToken> {
    const token = this.tokens.generateStepUpToken();
    const issued: StepUpToken = {
      token,
      actorId: principal.actorId,
      sessionId: principal.sessionId,
      action,
      expiresAt: new Date(now.getTime() + STEP_UP_TOKEN_TTL_SECONDS * 1000),
    };

    await this.stepUpTokens.create(
      {
        tokenHash: this.tokens.hashToken(token),
        actorId: issued.actorId,
        sessionId: issued.sessionId,
        action: issued.action,
        expiresAt: issued.expiresAt,
        consumedAt: null,
        createdAt: now,
      },
      transaction,
    );

    return issued;
  }

  async verify(token: string, action: string, now: Date = new Date()): Promise<boolean> {
    const record = await this.stepUpTokens.findByHash(this.tokens.hashToken(token));
    if (!record || record.action !== action || record.expiresAt <= now) {
      return false;
    }

    // Compare-and-set: a reused token loses the race and returns false.
    return this.stepUpTokens.consume(record.tokenHash, now);
  }
}
