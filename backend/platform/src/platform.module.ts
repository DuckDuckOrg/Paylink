import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import 'dotenv/config';
import { CacheModule } from './cache/cache.module';
import configuration from './config/configuration';
import { environmentFiles } from './config/environment';
import { validationSchema } from './config/validation.schema';
import { HealthModule } from './health/health.module';

/** Shared infrastructure. The service owns and provides its Prisma client. */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: environmentFiles(),
      load: [configuration],
      // Nest 12 moved validationSchema to Standard Schema; Joi still works via
      // validate, and the schema stays the single source of required env vars.
      validate: (config) => {
        const { error, value } = validationSchema.validate(config, {
          allowUnknown: true,
          abortEarly: true,
        });
        if (error) {
          throw new Error(error.message);
        }
        return value;
      },
    }),
    CacheModule,
    HealthModule,
  ],
  exports: [HealthModule],
})
export class PlatformModule {}
