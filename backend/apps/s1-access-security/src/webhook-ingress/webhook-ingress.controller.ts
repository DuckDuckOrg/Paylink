import { Body, Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth-rbac/decorators/public.decorator';
import { WebhookIngressService } from './webhook-ingress.service';
import { TopUpNetCallbackDto } from './dto/webhook.dto';

/** TopUpNet authenticates with HMAC over the raw body, never a bearer token. */
@Public()
@Controller('webhooks')
export class WebhookIngressController {
  constructor(private readonly ingress: WebhookIngressService) {}

  @Post('topupnet')
  @HttpCode(200)
  receiveTopUpNetCallback(
    @Body() body: TopUpNetCallbackDto,
    @Req() request: Request & { rawBody?: Buffer },
    @Headers('x-topupnet-signature') signature = '',
    @Headers('x-topupnet-nonce') nonce = '',
    @Headers('x-topupnet-timestamp') timestamp = '',
  ): Promise<unknown> {
    return this.ingress.receiveTopUpNetCallback(
      body,
      { signature, nonce, timestamp },
      request.rawBody?.toString('utf8'),
    );
  }
}
