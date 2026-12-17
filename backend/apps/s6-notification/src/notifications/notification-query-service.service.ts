import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { NotificationDelivery, NotificationTask } from '@prisma/client';
import type { NotificationsQueryDto } from './dto/notifications.dto';
import {
  NotificationCursor,
  NotificationTaskRepository,
} from './repositories/notification-task.repository';
import { NotificationDeliveryRepository } from './repositories/notification-delivery.repository';
import { NotificationActor, requireNotificationReader } from './actor-context';

const CURSOR_SCOPE = 'notifications.list';

interface CursorPayload {
  s: string;
  t: string;
  id: string;
}

export interface NotificationListItem {
  notificationId: string;
  paymentRef: string | null;
  channel: NotificationTask['channel'];
  status: NotificationTask['status'];
  attempts: number;
  nextDueAt: Date;
  deliveredAt: Date | null;
}

export interface NotificationDeliveryView {
  deliveryId: string;
  attemptNo: number;
  providerStatus: string | null;
  errorCode: string | null;
  attemptedAt: Date;
  deliveredAt: Date | null;
}

export interface NotificationView extends NotificationListItem {
  deliveries: NotificationDeliveryView[];
}

export interface NotificationPage {
  items: NotificationListItem[];
  nextCursor: string | null;
}

export function encodeCursor(cursor: NotificationCursor): string {
  const payload: CursorPayload = {
    s: CURSOR_SCOPE,
    t: cursor.createdAt.toISOString(),
    id: cursor.notificationId,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(value: string): NotificationCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as Partial<CursorPayload> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      parsed.s !== CURSOR_SCOPE ||
      typeof parsed.t !== 'string' ||
      typeof parsed.id !== 'string' ||
      !isUUID(parsed.id)
    ) {
      throw new Error('invalid cursor payload');
    }
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime())) {
      throw new Error('invalid cursor payload');
    }
    return { createdAt, notificationId: parsed.id };
  } catch {
    throw new BadRequestException('cursor is invalid');
  }
}

@Injectable()
export class NotificationQueryService {
  constructor(
    private readonly tasks: NotificationTaskRepository,
    private readonly deliveries: NotificationDeliveryRepository,
  ) {}

  async list(actor: NotificationActor, query: NotificationsQueryDto): Promise<NotificationPage> {
    requireNotificationReader(actor);
    const limit = query.limit ?? 25;
    const rows = await this.tasks.findByOwner(actor.actorId, {
      ...(query.status ? { status: query.status } : {}),
      ...(query.cursor ? { cursor: decodeCursor(query.cursor) } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((task) => this.listView(task)),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt, notificationId: last.notificationId })
          : null,
    };
  }

  async get(notificationId: string, actor: NotificationActor): Promise<NotificationView> {
    requireNotificationReader(actor);
    if (!isUUID(notificationId)) {
      throw new NotFoundException('Notification not found');
    }
    const task = await this.tasks.findById(notificationId);
    if (!task || task.ownerId !== actor.actorId) {
      throw new NotFoundException('Notification not found');
    }
    const deliveries = await this.deliveries.findByTask(notificationId);
    return {
      ...this.listView(task),
      deliveries: deliveries.map((delivery) => this.deliveryView(delivery)),
    };
  }

  private listView(task: NotificationTask): NotificationListItem {
    return {
      notificationId: task.notificationId,
      paymentRef: task.paymentRef,
      channel: task.channel,
      status: task.status,
      attempts: task.attempts,
      nextDueAt: task.nextDueAt,
      deliveredAt: task.deliveredAt,
    };
  }

  private deliveryView(delivery: NotificationDelivery): NotificationDeliveryView {
    return {
      deliveryId: delivery.deliveryId,
      attemptNo: delivery.attemptNo,
      providerStatus: delivery.providerStatus,
      errorCode: delivery.errorCode,
      attemptedAt: delivery.attemptedAt,
      deliveredAt: delivery.deliveredAt,
    };
  }
}
