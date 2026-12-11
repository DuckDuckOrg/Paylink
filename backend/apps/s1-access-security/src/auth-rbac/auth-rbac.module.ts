import { Module } from '@nestjs/common';
import { AuthRbacController } from './auth-rbac.controller';
import { AuthRbacService } from './auth-rbac.service';
import { OtpChallengeService } from './otp-challenge-service.service';
import { RbacPolicy } from './rbac-policy.service';
import { PrismaSessionRepository, SessionRepository } from './repositories/session.repository';
import { StepUpPolicy } from './step-up-policy.service';
import { TokenService } from './token-service.service';

@Module({
  controllers: [AuthRbacController],
  providers: [
    { provide: SessionRepository, useClass: PrismaSessionRepository },
    PrismaSessionRepository,
    AuthRbacService,
    TokenService,
    OtpChallengeService,
    RbacPolicy,
    StepUpPolicy,
  ],
  exports: [SessionRepository],
})
export class AuthRbacModule {}
