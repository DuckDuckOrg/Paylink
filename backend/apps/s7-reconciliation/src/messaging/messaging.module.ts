import { Module } from '@nestjs/common';
import { InMemoryMessageConsumer } from './in-memory-message-consumer.adapter';
import { KafkaMessageConsumer } from './kafka-message-consumer.adapter';
import { MessageConsumerPort } from './message-broker.port';

/**
 * Async boundary. S7 builds its own read model from events; it never reads
 * another service's tables.
 */
@Module({
  providers: [
    KafkaMessageConsumer,
    { provide: MessageConsumerPort, useExisting: KafkaMessageConsumer },
    InMemoryMessageConsumer,
  ],
  exports: [MessageConsumerPort],
})
export class MessagingModule {}
