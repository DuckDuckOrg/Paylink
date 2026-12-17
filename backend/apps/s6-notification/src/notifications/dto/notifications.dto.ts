import { PaginationQueryDto } from '@paylink/platform';
import { IsIn, IsOptional } from 'class-validator';
import { NOTIFICATION_TASK_STATUSES } from '@paylink/platform';

export class NotificationsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(NOTIFICATION_TASK_STATUSES)
  status?: (typeof NOTIFICATION_TASK_STATUSES)[number];
}

/**
 * Repository-level query (diagram: NotificationQuery). Owner filtering belongs
 * to the notification API; this type only carries the fields the repository maps.
 */
export interface NotificationQuery {
  status?: (typeof NOTIFICATION_TASK_STATUSES)[number];
  cursor?: string;
  limit?: number;
}
