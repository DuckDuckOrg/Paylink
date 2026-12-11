import { BadGatewayException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { serviceForPath } from './route-table';

export interface ForwardRequest {
  method: string;
  /** Original URL including the `/api/v1` prefix and the query string. */
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ForwardResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const forwardedHeaders = [
  'authorization',
  'cookie',
  'content-type',
  'idempotency-key',
  'x-step-up-token',
  'x-request-id',
  'x-forwarded-for',
  'x-forwarded-proto',
];

const droppedResponseHeaders = ['content-encoding', 'content-length', 'transfer-encoding'];

/** The only public entry point: route by owner, never by a caller-supplied host. */
@Injectable()
export class GatewayService {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {}

  async forward(request: ForwardRequest): Promise<ForwardResponse> {
    const owner = serviceForPath(request.url);
    if (!owner || owner === 's1') {
      throw new NotFoundException(`No downstream service owns ${request.url}`);
    }

    const services = this.config.get<Record<string, string>>('serviceUrls');
    const base = services?.[owner];
    if (!base) {
      throw new BadGatewayException(`No base URL configured for ${owner}`);
    }

    const headers: Record<string, string> = {};
    for (const name of forwardedHeaders) {
      const value = request.headers[name];
      if (typeof value === 'string') {
        headers[name] = value;
      }
    }
    if (request.body !== undefined) {
      headers['content-type'] = 'application/json';
    }

    let response: Response;
    try {
      response = await this.http.request(new URL(request.url, base).toString(), {
        method: request.method,
        headers,
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new BadGatewayException(`Upstream ${owner} unavailable: ${message}`);
    }

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      if (!droppedResponseHeaders.includes(name.toLowerCase())) {
        responseHeaders[name] = value;
      }
    });

    return {
      status: response.status,
      headers: responseHeaders,
      body: await response.text(),
    };
  }
}
