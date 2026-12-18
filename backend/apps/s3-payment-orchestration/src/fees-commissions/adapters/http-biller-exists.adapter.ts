import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { BillerExistsPort } from '../ports/biller-exists.port';

const MAX_PAGES = 100;

/** Reads S5's catalog by id; S3 keeps no writable copy of biller data. */
@Injectable()
export class HttpBillerExistsAdapter extends BillerExistsPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async exists(billerId: string): Promise<boolean> {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s5;
    if (!base) {
      throw new ServiceUnavailableException('Biller catalog is not configured.');
    }
    const token = this.config.get<string>('internalServiceToken');
    const headers: Record<string, string> = {};
    if (token) {
      headers['x-internal-service-token'] = token;
    }

    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = new URL(`${base.replace(/\/$/, '')}/api/v1/billers`);
      url.searchParams.set('includeDisabled', 'true');
      url.searchParams.set('limit', '100');
      if (cursor) {
        url.searchParams.set('cursor', cursor);
      }

      let response: Response;
      try {
        response = await this.http.request(url.toString(), { headers });
      } catch {
        throw new ServiceUnavailableException('Biller catalog is unavailable.');
      }
      if (!response.ok) {
        throw new ServiceUnavailableException('Biller catalog is unavailable.');
      }

      const result = (await response.json()) as {
        items?: Array<{ billerId?: string }>;
        nextCursor?: string | null;
      };
      if (result.items?.some((item) => item.billerId === billerId)) {
        return true;
      }
      if (!result.nextCursor || result.nextCursor === cursor) {
        return false;
      }
      cursor = result.nextCursor;
    }
    return false;
  }
}
