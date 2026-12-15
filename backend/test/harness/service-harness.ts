import { Test } from '@nestjs/testing';
import type { INestApplication, Type } from '@nestjs/common';
import { configureApp } from '@paylink/platform';
import { createMockPrisma } from './mock-prisma';

export interface BuiltHarness {
  app: INestApplication;
  prisma: Record<string, unknown>;
}

export async function buildServiceHarness(options: {
  module: Type<unknown>;
  prismaClass: Type<unknown>;
  overrides?: Array<{ token: unknown; value: unknown }>;
}): Promise<BuiltHarness> {
  const prisma = createMockPrisma();
  let builder = Test.createTestingModule({ imports: [options.module] })
    .overrideProvider(options.prismaClass)
    .useValue(prisma);

  for (const override of options.overrides ?? []) {
    builder = builder.overrideProvider(override.token as never).useValue(override.value);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return { app, prisma };
}
