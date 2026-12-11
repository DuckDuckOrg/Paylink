import { Injectable } from '@nestjs/common';
import type { NotificationTask, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class NotificationTaskRepository {
  abstract findById(id: string): Promise<NotificationTask | null>;
  abstract findMany(args?: Prisma.NotificationTaskFindManyArgs): Promise<NotificationTask[]>;
  abstract create(data: Prisma.NotificationTaskCreateInput): Promise<NotificationTask>;
}

@Injectable()
export class PrismaNotificationTaskRepository extends NotificationTaskRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<NotificationTask | null> {
    return this.prisma.notificationTask.findUnique({ where: { notificationId: id } });
  }
  findMany(args?: Prisma.NotificationTaskFindManyArgs): Promise<NotificationTask[]> {
    return this.prisma.notificationTask.findMany(args);
  }

  create(data: Prisma.NotificationTaskCreateInput): Promise<NotificationTask> {
    return this.prisma.notificationTask.create({ data });
  }
}
