import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { STEP_UP_ACTIONS } from '@paylink/platform';

export class LoginRequestDto {
  @IsString()
  @Length(3, 64)
  username!: string;

  @IsString()
  @Length(8, 256)
  password!: string;
}

export class RefreshTokenRequestDto {
  @IsString()
  @MinLength(16)
  refreshToken!: string;
}

export class OtpVerifyRequestDto {
  @IsUUID()
  challengeId!: string;

  @Matches(/^\d{6}$/)
  otp!: string;
}

export class StepUpChallengeRequestDto {
  @IsIn(STEP_UP_ACTIONS)
  action!: (typeof STEP_UP_ACTIONS)[number];
}

export class StepUpRequestDto {
  @IsIn(STEP_UP_ACTIONS)
  action!: (typeof STEP_UP_ACTIONS)[number];

  @Matches(/^\d{6}$/)
  otp!: string;
}

/** Kept here so the auth surface is typed even while every method returns 501. */
export class PrincipalDto {
  @IsUUID()
  actorId!: string;

  @IsIn(['CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM'])
  actorType!: string;

  @IsIn(['ACTIVE', 'BLOCKED'])
  accountStatus!: string;

  @IsIn(['ADMIN', 'SUPPORT', 'AUDITOR', 'SYSTEM'])
  role?: string | null;

  @IsUUID()
  sessionId?: string;
}

export class OtpChallengeDto {
  @IsUUID()
  challengeId!: string;

  @IsString()
  expiresAt!: string;

  @IsIn(['LOGIN', 'STEP_UP'])
  purpose!: string;

  @IsIn(['SMS', 'PUSH'])
  channel!: string;

  /** Development only: never present when NODE_ENV=production. */
  @IsOptional()
  @IsString()
  devOtp?: string;
}

export class TokenPairDto {
  @IsString()
  accessToken!: string;

  @IsString()
  refreshToken!: string;

  @IsString()
  tokenType!: string;

  @IsString()
  expiresAt!: string;

  principal!: PrincipalDto;
}

export class StepUpTokenDto {
  @IsString()
  stepUpToken!: string;

  @IsString()
  action!: string;

  @IsString()
  expiresAt!: string;
}

export class CustomerViewDto {
  @IsUUID()
  customerId!: string;

  @IsString()
  @MaxLength(120)
  phone!: string;
}
