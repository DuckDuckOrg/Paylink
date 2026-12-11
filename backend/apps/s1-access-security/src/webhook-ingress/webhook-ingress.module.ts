import { Module } from '@nestjs/common';
import { ResilientHttpClient } from '@paylink/platform';
import { HttpBillerIntakeAdapter } from './adapters/http-biller-intake.adapter';
import { HttpBillerKeyProvider } from './adapters/http-biller-key-provider.adapter';
import { BillerEventFactory } from './biller-event-factory.service';
import { NonceGuard } from './nonce-guard.service';
import { BillerIntakePort } from './ports/biller-intake.port';
import { BillerKeyProvider } from './ports/biller-key-provider.port';
import { SignatureVerifier } from './signature-verifier.service';
import { WebhookIngressController } from './webhook-ingress.controller';
import { WebhookIngressService } from './webhook-ingress.service';

@Module({
  controllers: [WebhookIngressController],
  providers: [
    WebhookIngressService,
    SignatureVerifier,
    { provide: BillerKeyProvider, useClass: HttpBillerKeyProvider },
    HttpBillerKeyProvider,
    { provide: BillerIntakePort, useClass: HttpBillerIntakeAdapter },
    HttpBillerIntakeAdapter,
    { provide: ResilientHttpClient, useFactory: () => new ResilientHttpClient() },
    NonceGuard,
    BillerEventFactory,
  ],
})
export class WebhookIngressModule {}
