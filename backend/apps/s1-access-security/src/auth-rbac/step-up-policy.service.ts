import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { STEP_UP_TOKEN_TTL_SECONDS } from './auth.constants';

import { AuthStepUpTokenRepository } from './repositories/auth-step-up-token.repository';
import { TokenService } from './token-service.service';

/** Issues and atomically consumes short-lived step-up tokens bound to one action. */
@Injectable()
export class StepUpPolicy {
  constructor(
    private readonly tokens: TokenService,
    private readonly stepUpTokens: AuthStepUpTokenRepository,
  ) {}

  async issue(
    principal: { actorId: string; actorType: string; sessionId: string },
    action: string,
    now = new Date(),
    transaction?: unknown,
  ): Promise<{ token: string; action: string; expiresAt: Date }> {
    const rawToken = this.tokens.generateStepUpToken();
    const record = {
      tokenHash: this.tokens.hashToken(rawToken),
      action,
      actorId: principal.actorId,
      sessionId: principal.sessionId,
      expiresAt: new Date(now.getTime() + STEP_UP_TOKEN_TTL_SECONDS * 1000),
      consumedAt: null,
      createdAt: now,
    };

    await this.stepUpTokens.create(record, transaction as any);
    return { token: rawToken, action, expiresAt: record.expiresAt };
  }

  async verify(
    token: string,
    action: string,
    principalOrNow?: { actorId: string; sessionId: string } | Date,
    nowArg = new Date(),
  ): Promise<any> {
    const principal =
      principalOrNow instanceof Date || principalOrNow === undefined ? undefined : principalOrNow;
    const now = principalOrNow instanceof Date ? principalOrNow : nowArg;
    const record = await this.stepUpTokens.findByHash(this.tokens.hashToken(token));
    if (!record) {
      if (!principal) return false;
      throw new UnauthorizedException('Invalid step-up token.');
    }
    if (record.action !== action) {
      if (!principal) return false;
      throw new ForbiddenException('Step-up token action mismatch.');
    }
    if (
      principal &&
      (record.actorId !== principal.actorId || record.sessionId !== principal.sessionId)
    ) {
      throw new ForbiddenException('Step-up token principal mismatch.');
    }
    if (record.consumedAt || record.expiresAt <= now) {
      if (!principal) return false;
      throw new UnauthorizedException('Step-up token expired or already used.');
    }

    const consumed = await this.stepUpTokens.consume(record.tokenHash, now);
    if (!consumed) {
      if (!principal) return false;
      throw new UnauthorizedException('Step-up token expired or already used.');
    }

    return principal ? record : true;
  }

  revokeOpen(
    actorId: string,
    sessionId: string,
    action: string,
    now = new Date(),
    transaction?: unknown,
  ): Promise<void> {
    return this.stepUpTokens.revokeOpen(actorId, sessionId, action, now, transaction as any);
  }
}
