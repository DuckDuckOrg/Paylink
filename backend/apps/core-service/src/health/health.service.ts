import { Injectable } from '@nestjs/common';
import { RedisService } from '../infrastructure/cache/redis.service';
import { PrismaService } from '../infrastructure/database/prisma.service';

export type DependencyStatus = 'ok' | 'error';

export interface LivenessResult {
  status: 'ok';
}

export interface ReadinessResult {
  status: DependencyStatus;
  database: DependencyStatus;
  cache: DependencyStatus;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  isAlive(): LivenessResult {
    return { status: 'ok' };
  }

  async isReady(): Promise<ReadinessResult> {
    const [database, cache] = await Promise.all([this.checkDatabase(), this.checkCache()]);

    return {
      status: database === 'ok' && cache === 'ok' ? 'ok' : 'error',
      database,
      cache,
    };
  }

  private async checkDatabase(): Promise<DependencyStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'ok';
    } catch {
      return 'error';
    }
  }

  private async checkCache(): Promise<DependencyStatus> {
    try {
      return (await this.redis.ping()) === 'PONG' ? 'ok' : 'error';
    } catch {
      return 'error';
    }
  }
}
