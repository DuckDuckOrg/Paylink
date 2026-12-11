import { Injectable, NotImplementedException } from '@nestjs/common';
import { NotificationTaskRepository } from './repositories/notification-task.repository';
import type { NotificationsQueryDto } from './dto/notifications.dto';

@Injectable()
export class NotificationService {
  constructor(protected readonly repository: NotificationTaskRepository) {}

  async listNotifications(_query: NotificationsQueryDto): Promise<never> {
    throw new NotImplementedException('notifications.list');
  }

  async getNotification(_notificationId: string): Promise<never> {
    throw new NotImplementedException('notifications.get');
  }
}
