import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { AuthRbacService } from './auth-rbac.service';
import { Public } from './decorators/public.decorator';
import {
  LoginRequestDto,
  OtpVerifyRequestDto,
  RefreshTokenRequestDto,
  StepUpChallengeRequestDto,
  StepUpRequestDto,
} from './dto/auth.dto';

@Controller('auth')
export class AuthRbacController {
  constructor(private readonly auth: AuthRbacService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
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
  logout(): Promise<unknown> {
    return this.auth.logout();
  }

  @Post('step-up/challenge')
  @HttpCode(202)
  stepUpChallenge(@Body() body: StepUpChallengeRequestDto): Promise<unknown> {
    return this.auth.stepUpChallenge(body);
  }

  @Post('step-up')
  @HttpCode(200)
  stepUp(@Body() body: StepUpRequestDto): Promise<unknown> {
    return this.auth.stepUp(body);
  }

  @Get('me')
  me(): Promise<unknown> {
    return this.auth.me();
  }
}
