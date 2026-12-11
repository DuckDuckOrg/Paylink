import { Module } from '@nestjs/common';
import { KafkaOutboxPublisher } from './kafka-outbox-publisher.adapter';
import { OutboxEventFactory } from './outbox-event-factory.service';
import { OutboxPoller } from './outbox-poller.service';
import { OutboxPublisher } from './outbox-publisher.port';
import { OutboxService } from './outbox-service.service';
import {
  OutboxEventRepository,
  PrismaOutboxEventRepository,
} from './repositories/outbox-event.repository';
import { OutboxRelayWorker } from './workers/outbox-relay-worker.worker';

/** S3 owns and relays its own outbox; S6 is not a shared outbox. */
@Module({
  providers: [
    { provide: OutboxEventRepository, useClass: PrismaOutboxEventRepository },
    PrismaOutboxEventRepository,
    { provide: OutboxPublisher, useClass: KafkaOutboxPublisher },
    KafkaOutboxPublisher,
    OutboxService,
    OutboxEventFactory,
    OutboxPoller,
    OutboxRelayWorker,
  ],
  exports: [OutboxService, OutboxEventRepository],
})
export class OutboxModule {}
