import { Injectable } from '@nestjs/common';

export class BillerTimeoutError extends Error {
  constructor(message = 'Biller request timed out') {
    super(message);
    this.name = 'BillerTimeoutError';
  }
}

export class BillerTransportError extends Error {
  constructor(message = 'Biller transport failure') {
    super(message);
    this.name = 'BillerTransportError';
  }
}

export interface HttpResponseData {
  status: number;
  body: string;
}

export abstract class BillerHttpClient {
  abstract request(
    url: string,
    options: {
      method: 'GET' | 'POST';
      headers?: Record<string, string>;
      body?: string;
      timeoutMs: number;
    },
  ): Promise<HttpResponseData>;
}

@Injectable()
export class HttpBillerClient extends BillerHttpClient {
  async request(
    url: string,
    options: {
      method: 'GET' | 'POST';
      headers?: Record<string, string>;
      body?: string;
      timeoutMs: number;
    },
  ): Promise<HttpResponseData> {
    try {
      const response = await fetch(url, {
        method: options.method,
        headers: options.headers,
        body: options.body,
        signal: AbortSignal.timeout(options.timeoutMs),
      });
      const body = await response.text();
      return { status: response.status, body };
    } catch (error) {
      const name =
        typeof error === 'object' && error !== null && 'name' in error
          ? String((error as { name?: unknown }).name)
          : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new BillerTimeoutError(
          error instanceof Error ? error.message : 'Biller request timed out',
        );
      }
      throw new BillerTransportError(error instanceof Error ? error.message : String(error));
    }
  }
}
