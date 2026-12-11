import { DynamicModule, Module } from '@nestjs/common';

@Module({})
export class WebhooksModule {
  static forRoot(): DynamicModule {
    return { module: WebhooksModule, global: true };
  }
}
