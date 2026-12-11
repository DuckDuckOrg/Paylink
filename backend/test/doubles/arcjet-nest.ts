import { DynamicModule, Injectable } from '@nestjs/common';

export const shield = (options?: unknown) => ({ options });

@Injectable()
export class ArcjetGuard {}

export class ArcjetModule {
  static forRoot(): DynamicModule {
    return { module: ArcjetModule, global: true };
  }
}
