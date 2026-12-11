import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module';
import { OutboxBackoffPolicy } from './outbox-backoff-policy.service';
import { OutboxEventFactory } from './outbox-event-factory.service';
import { OutboxPoller } from './outbox-poller.service';
import { OutboxService } from './outbox-service.service';
import {
  OutboxEventRepository,
  PrismaOutboxEventRepository,
} from './repositories/outbox-event.repository';
import { OutboxRelayWorker } from './workers/outbox-relay-worker.worker';

@Module({
  imports: [MessagingModule],
  providers: [
    { provide: OutboxEventRepository, useClass: PrismaOutboxEventRepository },
    PrismaOutboxEventRepository,
    OutboxService,
    OutboxEventFactory,
    OutboxPoller,
    OutboxBackoffPolicy,
    OutboxRelayWorker,
  ],
  exports: [OutboxEventRepository],
})
export class OutboxModule {}
