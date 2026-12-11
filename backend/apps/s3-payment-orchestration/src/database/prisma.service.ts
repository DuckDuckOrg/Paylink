import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { PrismaClient } from '@prisma/client';
import type { DatabaseProbe } from '@paylink/platform';

/** Generated per service from apps/s3-payment-orchestration/prisma/schema.prisma. */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy, DatabaseProbe {
  constructor(config: ConfigService) {
    const url = config.get<string>('databaseUrl');

    if (!url) {
      throw new Error('DATABASE_URL is not configured');
    }

    super({ datasources: { db: { url } } });
  }

  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
