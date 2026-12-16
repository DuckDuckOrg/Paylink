import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { matchRoute, RouteConfig, RouteId } from './route-table';

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

type Downstream = { id: RouteId; baseUrl: string; client: ResilientHttpClient };

export interface GatewayRequest {
  method: string;
  url: string;
  headers: Record<string, unknown>;
  body?: unknown;
  requestId?: string;
  actor?: { actorId?: string; actorType?: string; roles?: string[]; sessionId?: string };
  /** Aborts the downstream call when the client disconnects. */
  signal?: AbortSignal;
}

export interface GatewayResult {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/**
 * S1 is the single edge. It owns only routing and the first auth/RBAC gate;
 * downstream services own business errors and data. Failures are explicit 502s.
 */
@Injectable()
export class GatewayService {
  private readonly downstreams: Map<RouteId, Downstream>;

  constructor(
    config: ConfigService,
    private readonly clientForTests?: ResilientHttpClient,
  ) {
    const urls = (config.get<any>('serviceUrls') ?? {}) as Record<string, string | undefined>;
    const pick = (id: RouteId, key: string, fallback: string) => {
      const direct = config.get<string>(key);
      if (direct) return direct;
      if (Object.prototype.hasOwnProperty.call(urls, id)) return urls[id];
      return fallback;
    };
    const entries: Array<[RouteId, string | undefined]> = [
      ['s2', pick('s2', 's2Url', 'http://localhost:3001')],
      ['s3', pick('s3', 's3Url', 'http://localhost:3002')],
      ['s4', pick('s4', 's4Url', 'http://localhost:3003')],
      ['s5', pick('s5', 's5Url', 'http://localhost:3004')],
      ['s6', pick('s6', 's6Url', 'http://localhost:3005')],
      ['s7', pick('s7', 's7Url', 'http://localhost:3006')],
    ];
    this.downstreams = new Map(
      entries.map(([id, baseUrl]) => [
        id,
        {
          id,
          baseUrl: baseUrl ? String(baseUrl).replace(/\/$/, '') : '',
          client: this.clientForTests ?? new ResilientHttpClient(),
        },
      ]),
    );

    // Development defaults must never become a production routing table.
    if (config.get<string>('nodeEnv') === 'production') {
      for (const [id, downstream] of this.downstreams) {
        if (
          !downstream.baseUrl ||
          /^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(downstream.baseUrl)
        ) {
          throw new Error(`S${id.slice(1)}_URL must be configured for production`);
        }
      }
    }
  }

  async forward(request: GatewayRequest): Promise<GatewayResult> {
    const path = request.url.split('?')[0] ?? request.url;
    if (!path.startsWith('/api/v1/')) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: `No route for ${path}` });
    }
    if (path.startsWith('/api/v1/internal/')) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: `No route for ${request.method.toUpperCase()} ${path}`,
      });
    }

    const route = matchRoute(request.method, path);
    if (!route) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: `No route for ${request.method.toUpperCase()} ${path}`,
      });
    }

    return this.forwardTo(request, route);
  }

  private async forwardTo(request: GatewayRequest, route: RouteConfig): Promise<GatewayResult> {
    const downstream = this.downstreams.get(route.service);
    if (!downstream || !downstream.baseUrl || downstream.baseUrl === 'undefined') {
      throw new BadGatewayException({
        code: 'BAD_GATEWAY',
        message: `Unknown downstream ${route.service}`,
      });
    }
    const headers = this.forwardHeaders(request, route);
    const method = request.method.toUpperCase();
    // No blind retries for mutating methods. GET/HEAD use resilient client.
    const client = this.clientForTests ?? downstream.client;
    try {
      const url = `${downstream.baseUrl}${request.url}`;
      const timeout = AbortSignal.timeout(10_000);
      const init: RequestInit = {
        method,
        headers,
        signal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout,
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      };
      const response = this.clientForTests
        ? await client.request(url, init)
        : method === 'GET' || method === 'HEAD'
          ? await client.request(url, init)
          : await fetch(url, init);
      const text = await response.text();
      const contentType = response.headers.get('content-type') ?? undefined;
      return {
        status: response.status,
        headers: contentType ? { 'content-type': contentType } : {},
        body: text,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Upstream request failed';
      const isTimeout = /timeout|timed out|aborted/i.test(message);
      if (isTimeout) {
        throw new HttpException(
          {
            type: 'urn:paylink:problem:gateway-timeout',
            title: 'Gateway timeout',
            status: HttpStatus.GATEWAY_TIMEOUT,
            code: 'GATEWAY_TIMEOUT',
            detail: `${downstream.id} unavailable: ${message}`,
            requestId: request.requestId,
          },
          HttpStatus.GATEWAY_TIMEOUT,
        );
      }
      throw new BadGatewayException({
        type: 'urn:paylink:problem:bad-gateway',
        title: 'Bad gateway',
        status: HttpStatus.BAD_GATEWAY,
        code: 'BAD_GATEWAY',
        detail: `${downstream.id} unavailable: ${message}`,
        requestId: request.requestId,
      });
    }
  }

  private forwardHeaders(request: GatewayRequest, route: RouteConfig): Record<string, string> {
    const out: Record<string, string> = {};
    const allow = new Set([
      'accept',
      'content-type',
      'authorization',
      'idempotency-key',
      'x-request-id',
      'user-agent',
    ]);
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      const lower = name.toLowerCase();
      if (HOP_BY_HOP.has(lower) || !allow.has(lower) || typeof value !== 'string') continue;
      out[lower] = value;
    }
    const stepUpToken = request.headers?.['x-step-up-token'];
    if (route.stepUp && typeof stepUpToken === 'string') {
      out['x-step-up-token'] = stepUpToken;
    }
    const requestId =
      request.requestId ||
      (typeof request.headers?.['x-request-id'] === 'string'
        ? (request.headers['x-request-id'] as string)
        : undefined) ||
      randomUUID();
    out['x-request-id'] = requestId;
    const actor = request.actor;
    // Never forward spoofed incoming x-actor-*; only verified actor.
    if (actor?.actorId) out['x-actor-id'] = actor.actorId;
    if (actor?.actorType) out['x-actor-type'] = actor.actorType;
    if (actor?.sessionId) out['x-session-id'] = actor.sessionId;
    if (actor?.roles?.length) out['x-actor-roles'] = actor.roles.join(',');
    return out;
  }
}
