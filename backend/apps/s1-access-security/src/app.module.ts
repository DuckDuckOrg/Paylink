import { Module, type DynamicModule, type Provider, type Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ArcjetGuard, ArcjetModule, shield } from '@arcjet/nest';
import { PlatformModule } from '@paylink/platform';
import { ServiceBoardController } from '@paylink/platform';
import { AuthRbacModule } from './auth-rbac/auth-rbac.module';
import { S1AuthModule } from './auth/s1-auth.module';
import { DatabaseModule } from './database/database.module';
import { GatewayModule } from './gateway/gateway.module';
import { OutboxModule } from './outbox/outbox.module';
import { LeaseModule } from './ownership/lease.module';
import { WebhookIngressModule } from './webhook-ingress/webhook-ingress.module';

const arcjetKey = process.env.ARCJET_KEY;
const arcjetMode = process.env.ARCJET_MODE === 'LIVE' ? 'LIVE' : 'DRY_RUN';

const edgeImports: Array<Type<unknown> | DynamicModule> = [
  S1AuthModule,
  OutboxModule,
  // S1 forwards verified TopUpNet callbacks to S5; no outgoing webhook store.
];

const edgeProviders: Provider[] = [];

if (arcjetKey) {
  edgeImports.push(
    ArcjetModule.forRoot({
      key: arcjetKey,
      rules: [shield({ mode: arcjetMode })],
      isGlobal: true,
    }),
  );
  edgeProviders.push({ provide: APP_GUARD, useClass: ArcjetGuard });
}

@Module({
  imports: [
    PlatformModule,
    DatabaseModule,
    LeaseModule,
    AuthRbacModule,
    WebhookIngressModule,
    ...edgeImports,
    // Catch-all proxy last: S1-owned routes must register before it.
    GatewayModule,
  ],
  controllers: [ServiceBoardController],
  providers: edgeProviders,
})
export class AppModule {}
