import {
  BadGatewayException,
  GatewayTimeoutException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import {
  BillerIntegrationPort,
  type BillerInquireInput,
  type BillerInquireOutput,
  type BillerPayInput,
  type BillerPayOutput,
  type BillerStatusQueryInput,
  type BillerStatusQueryOutput,
} from '../ports/biller-integration-port.port';

@Injectable()
export class HttpBillerIntegrationAdapter extends BillerIntegrationPort {
  private readonly payHttp = new ResilientHttpClient({
    retries: 0,
    timeoutMs: 15_000,
    failureThreshold: 100,
  });

  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  private endpoint(suffix: string): { url: string; headers: Record<string, string> } {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s5;
    if (!base) {
      throw new ServiceUnavailableException('Biller integration service URL is not configured.');
    }
    const token = this.config.get<string>('internalServiceToken');
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token) {
      headers['x-internal-service-token'] = token;
    }
    return {
      url: `${base.replace(/\/$/, '')}/api/v1/internal/biller-integration/${suffix}`,
      headers,
    };
  }

  async inquire(input: BillerInquireInput): Promise<BillerInquireOutput> {
    const { url, headers } = this.endpoint('inquiries');
    let response: Response;
    try {
      response = await this.http.request(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
    } catch {
      throw new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: 'Biller integration service unavailable.',
      });
    }
    if (response.status === 504) {
      throw new GatewayTimeoutException({
        code: 'BILLER_TIMEOUT',
        message: 'Biller inquiry timed out.',
      });
    }
    if (response.status === 404) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller or service not found.' });
    }
    if (response.status === 422) {
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      throw new UnprocessableEntityException(body);
    }
    if (!response.ok) {
      throw new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: 'Biller inquiry failed.',
      });
    }
    return (await response.json()) as BillerInquireOutput;
  }

  async pay(input: BillerPayInput): Promise<BillerPayOutput> {
    const { url, headers } = this.endpoint('payments');
    try {
      const response = await this.payHttp.request(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!response.ok) {
        return { outcome: 'ERROR', reason: `S5 HTTP ${response.status}` };
      }
      return (await response.json()) as BillerPayOutput;
    } catch (error) {
      const name =
        typeof error === 'object' && error !== null && 'name' in error
          ? String((error as { name?: unknown }).name)
          : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        return { outcome: 'TIMEOUT', reason: 'Biller call timed out' };
      }
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async queryStatus(input: BillerStatusQueryInput): Promise<BillerStatusQueryOutput> {
    const { url, headers } = this.endpoint('status-queries');
    try {
      const response = await this.http.request(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!response.ok) {
        return { outcome: 'ERROR', reason: `S5 HTTP ${response.status}` };
      }
      return (await response.json()) as BillerStatusQueryOutput;
    } catch (error) {
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }
}
