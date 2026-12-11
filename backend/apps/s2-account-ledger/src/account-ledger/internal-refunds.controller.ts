import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import { RefundService } from './refund-service.service';

/**
 * Internal S2 credit called by S3's refund recovery, keyed by refundRequestId.
 * The route exists so recovery has a real target; the money path lands with
 * S3-4 and fails closed (501) until then.
 */
@Controller('internal/refunds')
export class InternalRefundsController {
  constructor(private readonly refunds: RefundService) {}

  @Post(':refundRequestId/credit')
  @HttpCode(200)
  creditRefund(@Param('refundRequestId') _refundRequestId: string): never {
    return this.refunds.notImplemented('refunds.credit');
  }
}
