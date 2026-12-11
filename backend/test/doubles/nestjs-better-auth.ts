import { Module, DynamicModule } from '@nestjs/common';

/** Controller-less stand-in: these tests boot module wiring, not Better Auth. */
@Module({})
export class AuthModule {
  static forRootAsync(): DynamicModule {
    return { module: AuthModule, global: true };
  }
}
