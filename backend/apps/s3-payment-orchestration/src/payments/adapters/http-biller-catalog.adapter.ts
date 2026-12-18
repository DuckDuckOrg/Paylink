import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import {
  BillerCatalogPort,
  type CatalogServiceDescriptor,
} from '../ports/biller-catalog-port.port';

@Injectable()
export class HttpBillerCatalogAdapter extends BillerCatalogPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async getService(billerId: string, serviceId: string): Promise<CatalogServiceDescriptor | null> {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s5;
    if (!base) {
      throw new ServiceUnavailableException('Biller catalog service URL is not configured.');
    }
    const url = `${base.replace(/\/$/, '')}/api/v1/internal/billers/${encodeURIComponent(billerId)}/services/${encodeURIComponent(serviceId)}`;
    const token = this.config.get<string>('internalServiceToken');
    const headers: Record<string, string> = {};
    if (token) {
      headers['x-internal-service-token'] = token;
    }

    let response: Response;
    try {
      response = await this.http.request(url, { headers });
    } catch {
      throw new ServiceUnavailableException('Biller catalog service is unavailable.');
    }
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new ServiceUnavailableException('Biller catalog lookup failed.');
    }
    return (await response.json()) as CatalogServiceDescriptor;
  }
}
