import { Injectable, Module, DynamicModule } from '@nestjs/common';

/**
 * Controller-less stand-in for the Better Auth wrapper. Tests boot module
 * wiring, not Better Auth. `AuthService` exists so the session-verifier adapter
 * can be constructed; it returns no session, which the guard maps to `401`.
 */
@Injectable()
export class AuthService {
  api = {
    getSession: async (_input: { headers: Headers }): Promise<null> => null,
  };
}

@Module({})
export class AuthModule {
  static forRootAsync(): DynamicModule {
    return {
      module: AuthModule,
      global: true,
      providers: [AuthService],
      exports: [AuthService],
    };
  }
}
