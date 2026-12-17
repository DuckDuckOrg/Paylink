import { Injectable } from '@nestjs/common';
import { NotificationTaskRepository } from './repositories/notification-task.repository';

@Injectable()
export class NotificationService {
  constructor(protected readonly repository: NotificationTaskRepository) {}
}
