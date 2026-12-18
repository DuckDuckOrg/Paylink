import { Injectable } from '@nestjs/common';
import type { NotificationTask } from '@prisma/client';
import { DeliveryReceipt, NotificationGatewayPort } from './ports/notification-gateway-port.port';
import { TemplateRenderer } from './template-renderer.service';

@Injectable()
export class SmsPushSender {
  constructor(
    private readonly gateway: NotificationGatewayPort,
    private readonly templates: TemplateRenderer,
  ) {}

  send(task: NotificationTask): Promise<DeliveryReceipt> {
    const message = this.templates.render({
      eventKey: task.eventKey,
      channel: task.channel,
      paymentRef: task.paymentRef,
    });
    return this.gateway.send({
      recipientRef: task.ownerId ?? 'unresolved-recipient',
      channel: task.channel,
      message,
      idempotencyKey: task.dedupKey,
    });
  }
}
