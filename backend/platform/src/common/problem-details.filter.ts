import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { inspect } from 'node:util';

interface ProblemBody {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  instance: string;
  requestId: string;
  errors?: Array<{ field: string; reason: string }>;
}

const CODES: Record<number, { code: string; title: string }> = {
  400: { code: 'VALIDATION_ERROR', title: 'Bad Request' },
  401: { code: 'UNAUTHENTICATED', title: 'Unauthorized' },
  403: { code: 'FORBIDDEN', title: 'Forbidden' },
  404: { code: 'NOT_FOUND', title: 'Not Found' },
  409: { code: 'CONFLICT', title: 'Conflict' },
  422: { code: 'UNPROCESSABLE_ENTITY', title: 'Unprocessable Entity' },
  429: { code: 'RATE_LIMITED', title: 'Too Many Requests' },
  501: { code: 'NOT_IMPLEMENTED', title: 'Not Implemented' },
  502: { code: 'BAD_GATEWAY', title: 'Bad Gateway' },
  503: { code: 'SERVICE_UNAVAILABLE', title: 'Service Unavailable' },
  504: { code: 'GATEWAY_TIMEOUT', title: 'Gateway Timeout' },
};

/**
 * RFC 7807 problem+json for every error. Nest's default exception body is
 * never returned: it leaks the stack shape and does not carry a code.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { requestId?: string }>();

    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const mapped = CODES[status] ?? { code: 'INTERNAL_ERROR', title: 'Internal Server Error' };
    let detail = 'Unexpected failure; no state was changed.';
    let errors: ProblemBody['errors'];
    let explicitCode: string | undefined;

    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      if (typeof body === 'string') {
        detail = body;
      } else if (body && typeof body === 'object') {
        const value = body as {
          message?: string | string[];
          detail?: string;
          error?: string;
          code?: unknown;
        };
        if (typeof value.code === 'string' && value.code.trim().length > 0) {
          explicitCode = value.code.trim();
        }
        if (Array.isArray(value.message)) {
          errors = value.message.map((reason) => ({ field: 'request', reason }));
          detail = 'Request validation failed.';
        } else if (typeof value.message === 'string') {
          detail = value.message;
        } else if (typeof value.detail === 'string' && value.detail.trim().length > 0) {
          detail = value.detail;
        }
      }
    } else {
      this.logger.error(inspect(exception, { depth: 4 }));
    }

    const code = explicitCode ?? mapped.code;
    const problem: ProblemBody = {
      type: `https://paylink.example/problems/${code.toLowerCase()}`,
      title: mapped.title,
      status: status as HttpStatus,
      code,
      detail,
      instance: request.originalUrl ?? request.url,
      requestId:
        request.requestId ??
        (typeof request.headers['x-request-id'] === 'string'
          ? request.headers['x-request-id']
          : ''),
      ...(errors ? { errors } : {}),
    };

    response.status(status).type('application/problem+json').send(problem);
  }
}
