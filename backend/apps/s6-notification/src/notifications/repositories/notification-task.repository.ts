import { Injectable } from '@nestjs/common';
import type { NotificationTask, NotificationTaskStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface NotificationCursor {
  createdAt: Date;
  notificationId: string;
}

export interface NotificationOwnerQuery {
  status?: NotificationTaskStatus;
  cursor?: NotificationCursor;
  limit: number;
}

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class NotificationTaskRepository {
  abstract save(task: NotificationTask): Promise<NotificationTask>;
  abstract findByDedupKey(dedupKey: string): Promise<NotificationTask | null>;
  abstract findDue(now: Date): Promise<NotificationTask[]>;
  abstract findByOwner(ownerId: string, query: NotificationOwnerQuery): Promise<NotificationTask[]>;
  abstract findById(id: string): Promise<NotificationTask | null>;
  abstract findMany(args?: Prisma.NotificationTaskFindManyArgs): Promise<NotificationTask[]>;
  abstract create(data: Prisma.NotificationTaskCreateInput): Promise<NotificationTask>;
}

@Injectable()
export class PrismaNotificationTaskRepository extends NotificationTaskRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(task: NotificationTask): Promise<NotificationTask> {
    const { notificationId, ...data } = task;
    return this.prisma.notificationTask.upsert({
      where: { notificationId },
      update: data,
      create: task,
    });
  }

  findByDedupKey(dedupKey: string): Promise<NotificationTask | null> {
    return this.prisma.notificationTask.findUnique({ where: { dedupKey } });
  }

  findDue(now: Date): Promise<NotificationTask[]> {
    return this.prisma.notificationTask.findMany({
      where: { status: 'PENDING', nextDueAt: { lte: now } },
      orderBy: { nextDueAt: 'asc' },
    });
  }

  findByOwner(ownerId: string, query: NotificationOwnerQuery): Promise<NotificationTask[]> {
    const { cursor } = query;
    return this.prisma.notificationTask.findMany({
      where: {
        ownerId,
        ...(query.status ? { status: query.status } : {}),
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                {
                  createdAt: cursor.createdAt,
                  notificationId: { lt: cursor.notificationId },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { notificationId: 'desc' }],
      take: query.limit,
    });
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
