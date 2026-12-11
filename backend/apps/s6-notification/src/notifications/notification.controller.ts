import { Controller, Get, Param, Query } from '@nestjs/common';
import { NotificationService } from './notification.service';
import { NotificationsQueryDto } from './dto/notifications.dto';

@Controller('notifications')
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  listNotifications(@Query() query: NotificationsQueryDto): Promise<unknown> {
    return this.notifications.listNotifications(query);
  }

  @Get(':notificationId')
  getNotification(@Param('notificationId') notificationId: string): Promise<unknown> {
    return this.notifications.getNotification(notificationId);
  }
}
