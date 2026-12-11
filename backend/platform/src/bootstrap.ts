import { INestApplication, Logger, Type, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { json, urlencoded } from 'express';
import type { Request } from 'express';
import { ProblemDetailsFilter } from './common/problem-details.filter';
import { RequestIdInterceptor } from './common/request-id.interceptor';

export interface BootstrapOptions {
  /**
   * S1 disables Nest's body parser because the Better Auth module installs its
   * own JSON/urlencoded parsers and attaches the raw body for webhook signing.
   */
  bodyParser?: boolean;
}

export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.useGlobalInterceptors(new RequestIdInterceptor());
  app.enableShutdownHooks();
}

export async function bootstrap(
  appModule: Type<unknown>,
  serviceName: string,
  options: BootstrapOptions = {},
): Promise<void> {
  const app =
    options.bodyParser === false
      ? await NestFactory.create(appModule, { bodyParser: false })
      : await NestFactory.create(appModule);

  if (options.bodyParser === false) {
    // Better Auth's wrapper is controller-less here, so it adds no parser. S1
    // parses JSON itself and keeps the raw bytes for webhook signatures.
    app.use(
      json({
        verify: (request: Request & { rawBody?: Buffer }, _res, buffer) => {
          request.rawBody = Buffer.from(buffer);
        },
      }),
    );
    app.use(urlencoded({ extended: true }));
  }

  configureApp(app);

  const config = app.get(ConfigService);
  const port = config.get<number>('port') ?? 3000;
  const name = config.get<string>('serviceName') || serviceName;

  await app.listen(port);
  Logger.log(`${name} listening on http://0.0.0.0:${port}/api/v1`, 'Bootstrap');
}
