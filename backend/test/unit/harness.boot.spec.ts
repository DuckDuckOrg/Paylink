import { AppModule as S1 } from '../../apps/s1-access-security/src/app.module';
import { AppModule as S2 } from '../../apps/s2-account-ledger/src/app.module';
import { AppModule as S3 } from '../../apps/s3-payment-orchestration/src/app.module';
import { AppModule as S4 } from '../../apps/s4-fraud-risk/src/app.module';
import { AppModule as S5 } from '../../apps/s5-biller-integration/src/app.module';
import { AppModule as S6 } from '../../apps/s6-notification/src/app.module';
import { AppModule as S7 } from '../../apps/s7-reconciliation/src/app.module';
import { PrismaService as S1Prisma } from '../../apps/s1-access-security/src/database/prisma.service';
import { PrismaService as S2Prisma } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaService as S3Prisma } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { PrismaService as S4Prisma } from '../../apps/s4-fraud-risk/src/database/prisma.service';
import { PrismaService as S5Prisma } from '../../apps/s5-biller-integration/src/database/prisma.service';
import { PrismaService as S6Prisma } from '../../apps/s6-notification/src/database/prisma.service';
import { PrismaService as S7Prisma } from '../../apps/s7-reconciliation/src/database/prisma.service';
import { buildServiceHarness } from '../harness';

const services = [
  ['s1-access-security', S1, S1Prisma],
  ['s2-account-ledger', S2, S2Prisma],
  ['s3-payment-orchestration', S3, S3Prisma],
  ['s4-fraud-risk', S4, S4Prisma],
  ['s5-biller-integration', S5, S5Prisma],
  ['s6-notification', S6, S6Prisma],
  ['s7-reconciliation', S7, S7Prisma],
] as const;

describe('F3 harness boots each service with mocked Prisma', () => {
  beforeAll(() => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
  });

  it.each(services)('%s boots with a mocked PrismaService', async (_name, module, prismaClass) => {
    const { app, prisma } = await buildServiceHarness({
      module,
      prismaClass,
    });

    expect(app.getHttpAdapter()).toBeDefined();
    expect((prisma.$connect as jest.Mock).mock.calls.length).toBe(0);

    await app.close();
  });
});
