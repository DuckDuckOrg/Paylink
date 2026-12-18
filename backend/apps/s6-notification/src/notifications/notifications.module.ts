import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module';
import { BackoffPolicy } from './backoff-policy.service';
import { DeduplicationService } from './deduplication-service.service';
import { NotificationController } from './notification.controller';
import { NotificationQueryService } from './notification-query-service.service';
import { NotificationService } from './notification.service';
import { MockNotificationGateway } from './adapters/mock-notification-gateway.adapter';
import { EventDedupeCache, RedisEventDedupeCache } from './ports/event-dedupe-cache.port';
import {
  NotificationGatewayPort,
  UnconfiguredNotificationGateway,
} from './ports/notification-gateway-port.port';
import {
  NotificationEventRepository,
  PrismaNotificationEventRepository,
} from './repositories/notification-event.repository';
import {
  NotificationDeliveryRepository,
  PrismaNotificationDeliveryRepository,
} from './repositories/notification-delivery.repository';
import {
  NotificationTaskRepository,
  PrismaNotificationTaskRepository,
} from './repositories/notification-task.repository';
import { RetryHandler } from './retry-handler.service';
import { SmsPushSender } from './sms-push-sender.service';
import { TemplateRenderer } from './template-renderer.service';
import { NotificationEventConsumer } from './workers/notification-event-consumer.worker';
import { NotificationDispatcherWorker } from './workers/notification-dispatcher.worker';
import { OtpNotificationConsumer } from './otp/otp-notification.consumer';
import {
  OtpNotificationRepository,
  PrismaOtpNotificationRepository,
} from './otp/otp-notification.repository';

@Module({
  imports: [MessagingModule],
  controllers: [NotificationController],
  providers: [
    {
      provide: NotificationTaskRepository,
      useClass: PrismaNotificationTaskRepository,
    },
    PrismaNotificationTaskRepository,
    {
      provide: NotificationDeliveryRepository,
      useClass: PrismaNotificationDeliveryRepository,
    },
    PrismaNotificationDeliveryRepository,
    {
      provide: NotificationEventRepository,
      useClass: PrismaNotificationEventRepository,
    },
    PrismaNotificationEventRepository,
    { provide: EventDedupeCache, useClass: RedisEventDedupeCache },
    NotificationService,
    NotificationQueryService,
    TemplateRenderer,
    SmsPushSender,
    RetryHandler,
    BackoffPolicy,
    DeduplicationService,
    {
      provide: NotificationGatewayPort,
      useFactory: (mock: MockNotificationGateway) =>
        process.env.NODE_ENV === 'production' ? new UnconfiguredNotificationGateway() : mock,
      inject: [MockNotificationGateway],
    },
    MockNotificationGateway,
    TemplateRenderer,
    NotificationEventConsumer,
    NotificationDispatcherWorker,
    { provide: OtpNotificationRepository, useClass: PrismaOtpNotificationRepository },
    PrismaOtpNotificationRepository,
    OtpNotificationConsumer,
  ],
  exports: [NotificationTaskRepository, NotificationDeliveryRepository],
})
export class NotificationsModule {}
