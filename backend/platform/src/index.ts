// Re-exported so services inject the same ConfigService class instance that
// PlatformModule registers. Importing it straight from @nestjs/config resolves
// to each package's own node_modules copy, and Nest DI compares class identity.
export { ConfigService } from '@nestjs/config';
export * from './bootstrap';
export * from './platform.module';
export * from './cache/cache.module';
export * from './cache/redis.service';
export * from './config/configuration';
export * from './config/environment';
export * from './config/validation.schema';
export * from './contracts/api-enums';
export * from './contracts/money';
export * from './contracts/pagination.dto';
export * from './database/database-probe';
export * from './database/with-transaction-retry';
export * from './health/health.controller';
export * from './health/health.module';
export * from './health/health.service';
export * from './health/service-board.controller';
export * from './health/service-board.service';
export * from './http/resilient-http-client';
