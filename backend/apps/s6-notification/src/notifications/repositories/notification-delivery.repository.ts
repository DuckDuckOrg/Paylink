import { Injectable } from '@nestjs/common';
import type { NotificationDelivery, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class NotificationDeliveryRepository {
  abstract append(delivery: NotificationDelivery): Promise<NotificationDelivery>;
  abstract findByTask(notificationId: string): Promise<NotificationDelivery[]>;
  abstract findById(id: string): Promise<NotificationDelivery | null>;
  abstract findMany(
    args?: Prisma.NotificationDeliveryFindManyArgs,
  ): Promise<NotificationDelivery[]>;
  abstract create(data: Prisma.NotificationDeliveryCreateInput): Promise<NotificationDelivery>;
}

@Injectable()
export class PrismaNotificationDeliveryRepository extends NotificationDeliveryRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  append(delivery: NotificationDelivery): Promise<NotificationDelivery> {
    return this.prisma.notificationDelivery.create({ data: delivery });
  }

  findByTask(notificationId: string): Promise<NotificationDelivery[]> {
    return this.prisma.notificationDelivery.findMany({
      where: { notificationId },
      orderBy: { attemptNo: 'asc' },
    });
  }

  findById(id: string): Promise<NotificationDelivery | null> {
    return this.prisma.notificationDelivery.findUnique({ where: { deliveryId: id } });
  }
  findMany(args?: Prisma.NotificationDeliveryFindManyArgs): Promise<NotificationDelivery[]> {
    return this.prisma.notificationDelivery.findMany(args);
  }

  create(data: Prisma.NotificationDeliveryCreateInput): Promise<NotificationDelivery> {
    return this.prisma.notificationDelivery.create({ data });
  }
}
