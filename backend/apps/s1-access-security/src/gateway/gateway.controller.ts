import { All, Controller, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { GatewayService } from './gateway.service';

@Controller()
export class GatewayController {
  constructor(private readonly gateway: GatewayService) {}

  @All('*path')
  async proxy(@Req() request: Request, @Res() response: Response): Promise<void> {
    const forwarded = await this.gateway.forward({
      method: request.method,
      url: request.originalUrl,
      headers: request.headers,
      body: request.body,
    });

    response.status(forwarded.status);
    for (const [name, value] of Object.entries(forwarded.headers)) {
      response.setHeader(name, value);
    }
    response.send(forwarded.body);
  }
}
