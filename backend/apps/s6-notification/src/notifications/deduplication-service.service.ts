import { Injectable } from '@nestjs/common';
import { NotificationTaskRepository } from './repositories/notification-task.repository';

@Injectable()
export class DeduplicationService {
  constructor(private readonly tasks: NotificationTaskRepository) {}

  async alreadyQueued(dedupKey: string): Promise<boolean> {
    return (await this.tasks.findByDedupKey(dedupKey)) !== null;
  }
}
