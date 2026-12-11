import { jest } from '@jest/globals';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { configureApp } from '@paylink/platform';
import { AppModule as S1 } from '../../apps/s1-access-security/src/app.module';
import { AppModule as S2 } from '../../apps/s2-account-ledger/src/app.module';
import { AppModule as S3 } from '../../apps/s3-payment-orchestration/src/app.module';
import { AppModule as S4 } from '../../apps/s4-fraud-risk/src/app.module';
import { AppModule as S5 } from '../../apps/s5-biller-integration/src/app.module';
import { AppModule as S6 } from '../../apps/s6-notification/src/app.module';
import { AppModule as S7 } from '../../apps/s7-reconciliation/src/app.module';

describe('service module wiring', () => {
  let app: INestApplication;

  beforeAll(() => {
    process.env.SERVICE_VERSION = 'test';
    // No broker or database background loops while asserting module wiring.
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
  });

  afterEach(async () => {
    await app?.close();
  });

  it.each([
    ['s1-access-security', S1],
    ['s2-account-ledger', S2],
    ['s3-payment-orchestration', S3],
    ['s4-fraud-risk', S4],
    ['s5-biller-integration', S5],
    ['s6-notification', S6],
    ['s7-reconciliation', S7],
  ])('%s boots independently with platform and diagram providers', async (_name, appModule) => {
    const moduleRef = await Test.createTestingModule({ imports: [appModule] }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    expect(app.getHttpAdapter()).toBeDefined();
    expect(jest.isMockFunction(app.getHttpAdapter().get)).toBe(false);
  });
});
