import { Module } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { admin, bearer, twoFactor } from 'better-auth/plugins';
import { PrismaService } from '../database/prisma.service';

/**
 * Better Auth owns identities and sessions in S1. Controllers stay disabled until
 * the 44-route contract is implemented on top of it, and the global guard is off
 * so stub routes remain reachable (they answer 501, not 401).
 *
 * The wrapper replaces Nest's body parser; S1 is created with
 * `{ bodyParser: false }` in main.ts, and `rawBody` keeps the TopUpNet webhook
 * signature verifiable once that handler is real.
 */
@Module({
  imports: [
    AuthModule.forRootAsync({
      inject: [ConfigService, PrismaService],
      disableControllers: true,
      disableGlobalAuthGuard: true,
      useFactory: (config: ConfigService, prisma: PrismaService) => ({
        auth: betterAuth({
          secret: config.get<string>('betterAuthSecret'),
          baseURL: config.get<string>('betterAuthUrl'),
          // The public contract's /auth/* routes are our controllers. Better
          // Auth's own handler lives beside them; once the stubs are real they
          // call auth.api, and the wrapper's controllers stay disabled.
          basePath: '/api/v1/identity',
          database: prismaAdapter(prisma, { provider: 'postgresql' }),
          emailAndPassword: { enabled: true },
          // better-auth 1.7.29 types let a plugin hook see `email?: string`
          // while BetterAuthPlugin requires it; the runtime plugins are fine.
          plugins: [admin(), bearer(), twoFactor()] as never,
        }),
        bodyParser: { rawBody: true },
      }),
    }),
  ],
})
export class S1AuthModule {}
