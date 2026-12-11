import { DynamicModule, Module } from '@nestjs/common';

@Module({})
export class OutboxModule {
  static forRoot(): DynamicModule {
    return { module: OutboxModule, global: true };
  }
}
