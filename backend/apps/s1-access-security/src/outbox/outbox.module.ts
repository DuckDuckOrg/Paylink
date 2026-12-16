import { Module } from '@nestjs/common';
import { KafkaOutboxPublisher } from './kafka-outbox-publisher.adapter';
import { OutboxPoller } from './outbox-poller.service';
import { OutboxPublisher } from './outbox-publisher.port';
import { OutboxService } from './outbox-service.service';
import {
  OutboxEventRepository,
  PrismaOutboxEventRepository,
} from './repositories/outbox-event.repository';
import { OutboxRelayWorker } from './workers/outbox-relay-worker.worker';

/** S1 owns and relays its own outbox; no in-memory outbox in prod path. */
@Module({
  providers: [
    { provide: OutboxEventRepository, useClass: PrismaOutboxEventRepository },
    PrismaOutboxEventRepository,
    { provide: OutboxPublisher, useClass: KafkaOutboxPublisher },
    KafkaOutboxPublisher,
    OutboxService,
    OutboxPoller,
    OutboxRelayWorker,
  ],
  exports: [OutboxService, OutboxEventRepository],
})
export class OutboxModule {}
