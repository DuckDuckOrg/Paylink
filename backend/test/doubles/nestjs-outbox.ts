import { DynamicModule, Module } from '@nestjs/common';

/** Test double for the outbox producer API. Records appends, never delivers. */
export class Outbox<Tx = unknown> {
  readonly messages: Array<{ transaction: Tx; message: unknown }> = [];

  add(tx: Tx, message: unknown): unknown {
    this.messages.push({ transaction: tx, message });
    return message;
  }

  notify(): void {}
}

@Module({})
export class OutboxModule {
  static forRoot(): DynamicModule {
    return {
      module: OutboxModule,
      global: true,
      providers: [Outbox],
      exports: [Outbox],
    };
  }
}
