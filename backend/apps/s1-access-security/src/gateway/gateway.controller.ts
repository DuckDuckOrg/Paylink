import { All, Controller, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { GatewayService, type GatewayResult } from './gateway.service';

@Controller()
export class GatewayController {
  constructor(private readonly gateway: GatewayService) {}

  @All('*path')
  async proxy(@Req() request: Request, @Res() response: Response): Promise<void> {
    const req = request as Request & {
      requestId?: string;
      principal?: { actorId: string; actorType: string; sessionId: string; role: string | null };
    };
    const principal = req.principal;
    const abort = new AbortController();
    const onClose = (): void => {
      if (!response.writableEnded) abort.abort();
    };
    response.on('close', onClose);

    let forwarded: GatewayResult;
    try {
      forwarded = await this.gateway.forward({
        method: request.method,
        url: request.originalUrl,
        headers: request.headers as Record<string, unknown>,
        body: request.body,
        requestId: req.requestId,
        signal: abort.signal,
        actor: principal
          ? {
              actorId: principal.actorId,
              actorType: principal.actorType,
              sessionId: principal.sessionId,
              roles: principal.role ? [principal.role] : [],
            }
          : undefined,
      });
    } finally {
      response.off('close', onClose);
    }

    response.status(forwarded.status);
    for (const [name, value] of Object.entries(forwarded.headers)) {
      response.setHeader(name, value);
    }
    if (typeof forwarded.body === 'string') {
      response.send(forwarded.body);
      return;
    }
    response.json(forwarded.body);
  }
}
