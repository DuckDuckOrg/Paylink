import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HttpStepUpVerificationAdapter } from './http-step-up-verification.adapter';
import { StepUpGuard } from './step-up.guard';
import { StepUpVerificationPort } from './step-up-verification.port';

@Module({
  providers: [
    { provide: StepUpVerificationPort, useClass: HttpStepUpVerificationAdapter },
    HttpStepUpVerificationAdapter,
    { provide: APP_GUARD, useClass: StepUpGuard },
  ],
  exports: [StepUpVerificationPort],
})
export class StepUpModule {}
