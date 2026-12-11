import { Injectable, NotImplementedException } from '@nestjs/common';
import { SessionRepository } from './repositories/session.repository';
import type {
  LoginRequestDto,
  OtpVerifyRequestDto,
  RefreshTokenRequestDto,
  StepUpChallengeRequestDto,
  StepUpRequestDto,
} from './dto/auth.dto';

/**
 * Shaped after the Auth & RBAC class diagram. Better Auth owns identities and
 * sessions; the methods below are the contract the HTTP layer will call once the
 * wrapper is enabled. They throw until the business rules are implemented.
 */
@Injectable()
export class AuthRbacService {
  constructor(protected readonly repository: SessionRepository) {}

  async login(_request: LoginRequestDto): Promise<never> {
    throw new NotImplementedException('auth.login');
  }

  async verifyOtp(_request: OtpVerifyRequestDto): Promise<never> {
    throw new NotImplementedException('auth.verifyOtp');
  }

  async refreshToken(_request: RefreshTokenRequestDto): Promise<never> {
    throw new NotImplementedException('auth.refreshToken');
  }

  async logout(): Promise<never> {
    throw new NotImplementedException('auth.logout');
  }

  async stepUpChallenge(_request: StepUpChallengeRequestDto): Promise<never> {
    throw new NotImplementedException('auth.stepUpChallenge');
  }

  async stepUp(_request: StepUpRequestDto): Promise<never> {
    throw new NotImplementedException('auth.stepUp');
  }

  async me(): Promise<never> {
    throw new NotImplementedException('auth.me');
  }
}
