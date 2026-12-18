import { Injectable } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { BillerCatalogPort, type BillerServiceDescriptor } from '../ports/biller-catalog-port.port';

interface ServiceCatalogMetadataResponse {
  billerId: string;
  billerCode: string;
  billerEnabled: boolean;
  settlementCycle: 'REAL_TIME' | 'BATCH';
  serviceId: string;
  serviceCode: string;
  serviceEnabled: boolean;
  inputFields: Array<{
    fieldName: string;
    required: boolean;
    validationRegex: string | null;
  }>;
}

/** Internal S5 read for biller service metadata and input field definitions. */
@Injectable()
export class HttpBillerCatalogAdapter extends BillerCatalogPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  private baseUrl(): string {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s5;
    if (!base) {
      throw new Error('S5_URL is not configured');
    }
    return base.replace(/\/$/, '');
  }

  async getService(billerId: string, serviceId: string): Promise<BillerServiceDescriptor | null> {
    const response = await this.http.request(
      `${this.baseUrl()}/api/v1/internal/billers/${encodeURIComponent(billerId)}/services/${encodeURIComponent(serviceId)}`,
      { method: 'GET' },
    );
    return this.toDescriptor(response);
  }

  async getServiceById(serviceId: string): Promise<BillerServiceDescriptor | null> {
    const response = await this.http.request(
      `${this.baseUrl()}/api/v1/internal/services/${encodeURIComponent(serviceId)}`,
      { method: 'GET' },
    );
    return this.toDescriptor(response);
  }

  private async toDescriptor(response: Response): Promise<BillerServiceDescriptor | null> {
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`S5 catalog lookup failed: HTTP ${response.status}`);
    }
    const body = (await response.json()) as ServiceCatalogMetadataResponse;
    return {
      billerId: body.billerId,
      serviceId: body.serviceId,
      billerCode: body.billerCode,
      serviceCode: body.serviceCode,
      enabled: Boolean(body.billerEnabled && body.serviceEnabled),
      batchOnly: body.settlementCycle === 'BATCH',
      fields: (body.inputFields ?? []).map((field) => ({
        fieldName: field.fieldName,
        regex: field.validationRegex ?? null,
        required: field.required,
      })),
    };
  }
}
