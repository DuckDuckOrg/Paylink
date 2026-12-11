import { Controller, Get, Param, Query } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { BLOCK_SUBJECT_TYPES } from '@paylink/platform';
import { AccountBlockService } from './account-block-service.service';

class BlockStatusQueryDto {
  @IsIn(BLOCK_SUBJECT_TYPES)
  subjectType!: 'CUSTOMER' | 'AGENT';
}

/**
 * Internal read for S3: a payment checks manual blocks (S2) and velocity
 * blocks (S4) before moving money. Internal routes are not gateway-published.
 */
@Controller('internal/accounts')
export class InternalAccountBlockController {
  constructor(private readonly blocks: AccountBlockService) {}

  @Get(':accountId/block-status')
  async status(
    @Param('accountId') accountId: string,
    @Query() query: BlockStatusQueryDto,
  ): Promise<{ blocked: boolean }> {
    return { blocked: await this.blocks.isBlocked(query.subjectType, accountId) };
  }
}
