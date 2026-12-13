import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { BetterAuthSessionVerifier } from './adapters/better-auth-session-verifier.adapter';
import { AuthRbacController } from './auth-rbac.controller';
import { AuthRbacService } from './auth-rbac.service';
import { AuthorizationGuard } from './authorization.guard';
import { OtpChallengeService } from './otp-challenge-service.service';
import { SessionVerifier } from './ports/session-verifier.port';
import { RbacPolicy } from './rbac-policy.service';
import { PrismaSessionRepository, SessionRepository } from './repositories/session.repository';
import { S1AuthModule } from '../auth/s1-auth.module';
import { StepUpPolicy } from './step-up-policy.service';
import { TokenService } from './token-service.service';

@Module({
  imports: [S1AuthModule],
  controllers: [AuthRbacController],
  providers: [
    { provide: SessionRepository, useClass: PrismaSessionRepository },
    PrismaSessionRepository,
    AuthRbacService,
    TokenService,
    OtpChallengeService,
    RbacPolicy,
    StepUpPolicy,
    { provide: SessionVerifier, useClass: BetterAuthSessionVerifier },
    // Global, default-deny authentication and role gate. Registered once here;
    // AppModule imports this feature module, so it covers every S1 controller.
    { provide: APP_GUARD, useClass: AuthorizationGuard },
  ],
  exports: [SessionRepository, RbacPolicy, SessionVerifier],
})
export class AuthRbacModule {}
