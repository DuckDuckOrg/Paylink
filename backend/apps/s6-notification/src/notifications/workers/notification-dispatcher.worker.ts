import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { BackoffPolicy } from '../backoff-policy.service';
import { NotificationDeliveryRepository } from '../repositories/notification-delivery.repository';
import { NotificationTaskRepository } from '../repositories/notification-task.repository';
import { RetryHandler } from '../retry-handler.service';
import { SmsPushSender } from '../sms-push-sender.service';

/**
 * Delivers due notification tasks through the gateway. A send failure never
 * touches the payment: the task is retried with backoff and becomes
 * UNDELIVERED after the attempt cap.
 */
@Injectable()
export class NotificationDispatcherWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NotificationDispatcherWorker.name);
  private readonly enabled: boolean;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly tasks: NotificationTaskRepository,
    private readonly deliveries: NotificationDeliveryRepository,
    private readonly sender: SmsPushSender,
    private readonly backoff: BackoffPolicy,
    private readonly retry: RetryHandler,
    config: ConfigService,
  ) {
    this.enabled = config.get<boolean>('notificationDispatchEnabled') ?? true;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.runOnce().catch(() => undefined);
    }, 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  async runOnce(now = new Date(), limit = 50): Promise<number> {
    const due = await this.tasks.findDue(now);
    let delivered = 0;

    for (const task of due.slice(0, limit)) {
      const attemptNo = task.attempts + 1;
      try {
        const receipt = await this.sender.send(task);
        await this.deliveries.create({
          notification: { connect: { notificationId: task.notificationId } },
          channel: task.channel,
          attemptNo,
          providerStatus: receipt.providerMessageId ? 'SENT' : 'ACCEPTED',
          attemptedAt: now,
          deliveredAt: now,
        });
        await this.tasks.save({
          ...task,
          status: 'SENT',
          attempts: attemptNo,
          deliveredAt: now,
        });
        delivered += 1;
      } catch (error) {
        const undelivered = this.retry.decide(attemptNo) === 'UNDELIVERED';
        await this.deliveries.create({
          notification: { connect: { notificationId: task.notificationId } },
          channel: task.channel,
          attemptNo,
          providerStatus: undelivered ? 'UNDELIVERED' : 'FAILED',
          errorCode: 'GATEWAY_ERROR',
          attemptedAt: now,
        });
        await this.tasks.save({
          ...task,
          attempts: attemptNo,
          status: undelivered ? 'UNDELIVERED' : 'PENDING',
          nextDueAt: this.backoff.nextDueAt(attemptNo, now),
        });
        this.logger.warn(
          `notification ${task.notificationId} attempt ${attemptNo} ${
            undelivered ? 'undelivered' : 'failed; retry scheduled'
          }: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return delivered;
  }
}
