import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { S1AuthModule } from '../auth/s1-auth.module';
import { BetterAuthAccountLookupAdapter } from './adapters/better-auth-account-lookup.adapter';
import { BetterAuthSessionAdapter } from './adapters/better-auth-session.adapter';
import { BetterAuthSessionVerifier } from './adapters/better-auth-session-verifier.adapter';
import { OutboxOtpEventPublisher } from './adapters/outbox-otp-event-publisher.adapter';
import { RedisRateLimiterAdapter } from './adapters/redis-rate-limiter.adapter';
import { AuthorizationGuard } from './authorization.guard';
import { AuthRbacController } from './auth-rbac.controller';
import { InternalStepUpController } from './internal-step-up.controller';
import { InternalIdentityController } from './internal-identity.controller';
import { AuthRbacService } from './auth-rbac.service';
import { OtpChallengeService } from './otp-challenge-service.service';
import { AccountLookupPort } from './ports/account-lookup-port.port';
import { AuthAuditPort } from './ports/auth-audit-port.port';
import { OtpEventPublisher } from './ports/otp-event-publisher.port';
import { RateLimiterPort } from './ports/rate-limiter.port';
import { SessionRepository } from './ports/session-repository.port';
import { SessionVerifier } from './ports/session-verifier.port';
import { UnitOfWork } from './ports/unit-of-work.port';
import { RbacPolicy } from './rbac-policy.service';
import { PrismaAuthAuditRepository } from './repositories/auth-audit.repository';
import {
  AuthOtpChallengeRepository,
  PrismaAuthOtpChallengeRepository,
} from './repositories/auth-otp-challenge.repository';
import {
  AuthRefreshTokenRepository,
  PrismaAuthRefreshTokenRepository,
} from './repositories/auth-refresh-token.repository';
import {
  AuthStepUpTokenRepository,
  PrismaAuthStepUpTokenRepository,
} from './repositories/auth-step-up-token.repository';
import { PrismaUnitOfWork } from './repositories/prisma-unit-of-work';
import { StepUpPolicy } from './step-up-policy.service';
import { OutboxModule } from '../outbox/outbox.module';
import { TokenService } from './token-service.service';

@Module({
  imports: [S1AuthModule, OutboxModule],
  controllers: [AuthRbacController, InternalStepUpController, InternalIdentityController],
  providers: [
    AuthRbacService,
    TokenService,
    OtpChallengeService,
    RbacPolicy,
    StepUpPolicy,
    { provide: AccountLookupPort, useClass: BetterAuthAccountLookupAdapter },
    BetterAuthAccountLookupAdapter,
    { provide: SessionRepository, useClass: BetterAuthSessionAdapter },
    BetterAuthSessionAdapter,
    { provide: SessionVerifier, useClass: BetterAuthSessionVerifier },
    { provide: AuthOtpChallengeRepository, useClass: PrismaAuthOtpChallengeRepository },
    PrismaAuthOtpChallengeRepository,
    { provide: AuthRefreshTokenRepository, useClass: PrismaAuthRefreshTokenRepository },
    PrismaAuthRefreshTokenRepository,
    { provide: AuthStepUpTokenRepository, useClass: PrismaAuthStepUpTokenRepository },
    PrismaAuthStepUpTokenRepository,
    { provide: AuthAuditPort, useClass: PrismaAuthAuditRepository },
    PrismaAuthAuditRepository,
    { provide: OtpEventPublisher, useClass: OutboxOtpEventPublisher },
    OutboxOtpEventPublisher,
    { provide: RateLimiterPort, useClass: RedisRateLimiterAdapter },
    RedisRateLimiterAdapter,
    { provide: UnitOfWork, useClass: PrismaUnitOfWork },
    PrismaUnitOfWork,
    // Global, default-deny authentication and role gate. Registered once here;
    // AppModule imports this feature module, so it covers every S1 controller.
    { provide: APP_GUARD, useClass: AuthorizationGuard },
  ],
  exports: [SessionRepository, RbacPolicy, SessionVerifier],
})
export class AuthRbacModule {}
