import { Module } from '@nestjs/common';
import { ActorContextPort } from '../payments/ports/actor-context.port';
import { AuditPort } from '../payments/ports/audit-port.port';
import { PaymentUnitOfWork } from '../payments/unit-of-work.port';
import { RequestActorContextAdapter } from '../payments/adapters/request-actor-context.adapter';
import { IdempotencyStore } from '../payments/idempotency-store.service';
import {
  IdempotencyRecordRepository,
  PrismaIdempotencyRecordRepository,
} from '../payments/repositories/idempotency-record.repository';
import { PrismaAuditRecordRepository } from '../payments/repositories/audit-record.repository';
import { PrismaPaymentUnitOfWork } from '../payments/repositories/prisma-unit-of-work';

/**
 * Cross-feature S3 infrastructure: actor, audit, idempotency and the local
 * transaction. Both PaymentsModule and FeesCommissionsModule import it, so
 * neither has to import the other and the transaction wiring exists once.
 */
@Module({
  providers: [
    { provide: ActorContextPort, useClass: RequestActorContextAdapter },
    RequestActorContextAdapter,
    { provide: AuditPort, useClass: PrismaAuditRecordRepository },
    PrismaAuditRecordRepository,
    {
      provide: IdempotencyRecordRepository,
      useClass: PrismaIdempotencyRecordRepository,
    },
    PrismaIdempotencyRecordRepository,
    { provide: PaymentUnitOfWork, useClass: PrismaPaymentUnitOfWork },
    PrismaPaymentUnitOfWork,
    IdempotencyStore,
  ],
  exports: [
    ActorContextPort,
    AuditPort,
    IdempotencyRecordRepository,
    PaymentUnitOfWork,
    IdempotencyStore,
  ],
})
export class InfrastructureModule {}
