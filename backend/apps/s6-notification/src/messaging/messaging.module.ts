import { Module } from '@nestjs/common';
import { InMemoryMessageBroker } from './in-memory-message-broker.adapter';
import { MessageBrokerPort, MessageConsumerPort } from './message-broker.port';
import { KafkaMessageBroker } from './kafka-message-broker.adapter';

/**
 * Async communication boundary. Kafka is the production adapter; tests build
 * the in-memory one directly so no broker connection is attempted.
 */
@Module({
  providers: [
    KafkaMessageBroker,
    { provide: MessageBrokerPort, useExisting: KafkaMessageBroker },
    { provide: MessageConsumerPort, useExisting: KafkaMessageBroker },
    InMemoryMessageBroker,
  ],
  exports: [MessageBrokerPort, MessageConsumerPort],
})
export class MessagingModule {}
