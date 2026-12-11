import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ServiceStatus {
  name: string;
  status: 'ok' | 'error';
  version: string;
}

const DISPLAY_NAMES: Record<string, string> = {
  s1: 's1-access-security',
  s2: 's2-account-ledger',
  s3: 's3-payment-orchestration',
  s4: 's4-fraud-risk',
  s5: 's5-biller-integration',
  s6: 's6-notification',
  s7: 's7-reconciliation',
};

@Injectable()
export class ServiceBoardService {
  constructor(private readonly config: ConfigService) {}

  async list(): Promise<{ services: ServiceStatus[] }> {
    const urls = this.config.get<Record<string, string>>('serviceUrls') ?? {};

    const services = await Promise.all(
      Object.entries(urls).map(async ([key, url]) => {
        try {
          const response = await fetch(`${url}/api/v1/health`, {
            signal: AbortSignal.timeout(2000),
          });
          const body = (await response.json()) as { service?: string; version?: string };

          return {
            name: body.service ?? DISPLAY_NAMES[key] ?? key,
            status: response.ok ? ('ok' as const) : ('error' as const),
            version: body.version ?? this.config.get<string>('serviceVersion') ?? 'dev',
          };
        } catch {
          return {
            name: DISPLAY_NAMES[key] ?? key,
            status: 'error' as const,
            version: 'unknown',
          };
        }
      }),
    );

    return { services };
  }
}
