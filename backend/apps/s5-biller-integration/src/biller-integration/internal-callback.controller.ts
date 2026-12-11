import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { CallbackDeduplicator } from './callback-deduplicator.service';
import { BillerCallbackDto } from './dto/biller-callback.dto';

/** Internal routes are called by another service, not published through S1. */
@Controller('internal/billers')
export class InternalCallbackController {
  constructor(private readonly callbacks: CallbackDeduplicator) {}

  @Post(':code/callbacks')
  @HttpCode(200)
  intake(
    @Param('code') code: string,
    @Body() body: BillerCallbackDto,
  ): Promise<{ duplicate: boolean }> {
    return this.callbacks.intake(code, body);
  }
}
