import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../cache/redis.service';
import { DATABASE_PROBE } from '../database/database-probe';
import type { DatabaseProbe } from '../database/database-probe';

export type DependencyStatus = 'ok' | 'error' | 'disabled';

export interface LivenessResult {
  status: 'ok';
  service: string;
  version: string;
}

export interface ReadinessResult {
  status: 'ok' | 'degraded' | 'error';
  service: string;
  database: DependencyStatus;
  cache: DependencyStatus;
}

@Injectable()
export class HealthService {
  constructor(
    @Optional() @Inject(DATABASE_PROBE) private readonly database: DatabaseProbe | null,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  isAlive(): LivenessResult {
    return {
      status: 'ok',
      service: this.config.get<string>('serviceName'),
      version: this.config.get<string>('serviceVersion'),
    };
  }

  async isReady(): Promise<ReadinessResult> {
    const [database, cache] = await Promise.all([this.checkDatabase(), this.checkCache()]);

    const status = database === 'error' ? 'error' : cache === 'error' ? 'degraded' : 'ok';

    return {
      status,
      service: this.config.get<string>('serviceName'),
      database,
      cache,
    };
  }

  private async checkDatabase(): Promise<DependencyStatus> {
    if (!this.database) {
      return 'disabled';
    }

    try {
      await this.database.ping();
      return 'ok';
    } catch {
      return 'error';
    }
  }

  private async checkCache(): Promise<DependencyStatus> {
    try {
      const status = await this.redis.ping();

      if (status === 'disabled') {
        return 'disabled';
      }

      return status === 'PONG' ? 'ok' : 'error';
    } catch {
      return 'error';
    }
  }
}
