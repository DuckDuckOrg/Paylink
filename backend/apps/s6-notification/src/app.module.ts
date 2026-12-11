import { Module } from '@nestjs/common';
import { PlatformModule } from '@paylink/platform';
import { DatabaseModule } from './database/database.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OutboxModule } from './outbox/outbox.module';

@Module({
  imports: [PlatformModule, DatabaseModule, NotificationsModule, OutboxModule],
})
export class AppModule {}
