import { Controller, Get, Headers, Param, Query } from '@nestjs/common';
import { NotificationQueryService } from './notification-query-service.service';
import { NotificationsQueryDto } from './dto/notifications.dto';
import { actorFromHeaders } from './actor-context';

type HeaderMap = Record<string, string | string[] | undefined>;

@Controller('notifications')
export class NotificationController {
  constructor(private readonly notifications: NotificationQueryService) {}

  @Get()
  listNotifications(@Query() query: NotificationsQueryDto, @Headers() headers: HeaderMap) {
    return this.notifications.list(actorFromHeaders(headers), query);
  }

  @Get(':notificationId')
  getNotification(@Param('notificationId') notificationId: string, @Headers() headers: HeaderMap) {
    return this.notifications.get(notificationId, actorFromHeaders(headers));
  }
}
