import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ConfigService } from '@paylink/platform';
import { AuthRbacService } from './auth-rbac.service';
import { Public } from './decorators/public.decorator';

class InternalStepUpVerifyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  token!: string;
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  action!: string;
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  actorId!: string;
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  sessionId!: string;
}

/**
 * Internal S1 contract for downstream services (S3) to consume a step-up token.
 * Not in route-policy/gateway table; requires internal service token.
 */
@Controller('internal/auth')
export class InternalStepUpController {
  private readonly internalToken?: string;

  constructor(
    private readonly auth: AuthRbacService,
    config: ConfigService,
  ) {
    this.internalToken = config.get<string>('internalServiceToken') || undefined;
  }

  @Public()
  @Post('step-up/verify')
  @HttpCode(200)
  async verify(
    @Body() body: InternalStepUpVerifyDto,
    @Headers('x-internal-service-token') token?: string,
  ): Promise<{ valid: true; actorId: string; sessionId: string; action: string }> {
    if (!this.internalToken) {
      throw new ServiceUnavailableException({
        code: 'STEP_UP_VERIFICATION_UNAVAILABLE',
        message: 'Internal step-up verification is not configured.',
      });
    }
    if (!token || token !== this.internalToken) {
      throw new UnauthorizedException('Invalid internal service token.');
    }
    return this.auth.verifyStepUpToken(body);
  }
}
