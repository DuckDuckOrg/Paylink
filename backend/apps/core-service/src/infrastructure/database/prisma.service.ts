import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';

/**
 * Prisma connects lazily on first query, so the app can start even if the
 * database is briefly unavailable. /health/ready reports actual DB status.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService) {
    const url = config.get<string>('databaseUrl');

    if (!url) {
      throw new Error('DATABASE_URL is not configured');
    }

    super({ datasources: { db: { url } } });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
