import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthRbacService } from './auth-rbac.service';
import { Public } from './decorators/public.decorator';
import {
  LoginRequestDto,
  OtpVerifyRequestDto,
  PrincipalDto,
  RefreshTokenRequestDto,
  StepUpChallengeRequestDto,
  StepUpRequestDto,
} from './dto/auth.dto';
import type { AuthPrincipal } from './entities/auth-principal.entity';
import { bearerToken } from './authorization.guard';

type AuthenticatedRequest = Request & { principal?: AuthPrincipal };

@Controller('auth')
export class AuthRbacController {
  constructor(private readonly auth: AuthRbacService) {}

  @Public()
  @Post('login')
  @HttpCode(202)
  login(@Body() body: LoginRequestDto): Promise<unknown> {
    return this.auth.login(body);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  verifyOtp(@Body() body: OtpVerifyRequestDto): Promise<unknown> {
    return this.auth.verifyOtp(body);
  }

  @Public()
  @Post('token/refresh')
  @HttpCode(200)
  refreshToken(@Body() body: RefreshTokenRequestDto): Promise<unknown> {
    return this.auth.refreshToken(body);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Headers('authorization') authorization: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const token = bearerToken(authorization);
    if (!token || !request.principal) {
      throw new UnauthorizedException('Missing bearer token.');
    }

    await this.auth.logout(token, request.principal);
  }

  @Post('step-up/challenge')
  @HttpCode(202)
  stepUpChallenge(
    @Body() body: StepUpChallengeRequestDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<unknown> {
    return this.auth.stepUpChallenge(body, request.principal as AuthPrincipal);
  }

  @Post('step-up')
  @HttpCode(200)
  stepUp(@Body() body: StepUpRequestDto, @Req() request: AuthenticatedRequest): Promise<unknown> {
    return this.auth.stepUp(body, request.principal as AuthPrincipal);
  }

  @Get('me')
  me(@Req() request: AuthenticatedRequest): PrincipalDto {
    return this.auth.me(request.principal as AuthPrincipal);
  }
}
