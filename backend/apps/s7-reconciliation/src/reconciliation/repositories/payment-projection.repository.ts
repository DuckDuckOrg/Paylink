import { Injectable } from '@nestjs/common';
import { Money, PAYMENT_STATES } from '@paylink/platform';
import { PrismaService } from '../../database/prisma.service';
import { PaymentReadPort } from '../ports/payment-read-port.port';
import type { PaymentSnapshot } from '../domain/settlement';
import {
  PAYMENT_SNAPSHOT_AGGREGATE_TYPE,
  PAYMENT_SNAPSHOT_EVENT_TYPE,
} from '../domain/payment-projection';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const money = (value: unknown, field: string): Money => {
  if (typeof value !== 'string') {
    throw new TypeError(`Payment snapshot ${field} must be a decimal string`);
  }
  try {
    return Money.from(value);
  } catch {
    throw new TypeError(`Payment snapshot ${field} must be a two-place EGP decimal`);
  }
};

export function parsePaymentSnapshot(
  payload: unknown,
  fallbackPaymentRef: string,
): PaymentSnapshot {
  if (!isObject(payload)) {
    throw new TypeError('Payment snapshot payload must be an object');
  }
  const paymentRef = payload['paymentRef'] ?? fallbackPaymentRef;
  const state = payload['state'];
  if (typeof paymentRef !== 'string' || paymentRef.length === 0) {
    throw new TypeError('Payment snapshot paymentRef must be a non-empty string');
  }
  if (typeof state !== 'string' || !(PAYMENT_STATES as readonly string[]).includes(state)) {
    throw new TypeError(`Unknown payment state in snapshot: ${String(state)}`);
  }
  const billerReference = payload['billerReference'];
  if (
    billerReference !== undefined &&
    billerReference !== null &&
    typeof billerReference !== 'string'
  ) {
    throw new TypeError('Payment snapshot billerReference must be a string or null');
  }
  return {
    paymentRef,
    state,
    amountEgp: money(payload['amountEgp'], 'amountEgp'),
    feeEgp: money(payload['feeEgp'], 'feeEgp'),
    billerReference: (billerReference as string | null | undefined) ?? null,
  };
}

/**
 * Reads payment snapshots from S7's own `recon_projection`. The newest written
 * snapshot per payment wins, exactly like the analytics read model.
 */
@Injectable()
export class PrismaPaymentProjectionRepository extends PaymentReadPort {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByDate(from: Date, to: Date, billerId?: string): Promise<PaymentSnapshot[]> {
    const normalizedBillerId = billerId?.toLowerCase();
    const projections = await this.prisma.reconProjection.findMany({
      where: {
        aggregateType: PAYMENT_SNAPSHOT_AGGREGATE_TYPE,
        eventType: PAYMENT_SNAPSHOT_EVENT_TYPE,
        occurredAt: { gte: from, lt: to },
        ...(normalizedBillerId
          ? { payload: { path: ['billerId'], equals: normalizedBillerId } }
          : {}),
      },
      select: {
        projectionId: true,
        aggregateId: true,
        payload: true,
      },
      orderBy: [{ asOf: 'asc' }, { projectionId: 'asc' }],
    });

    const latest = new Map<string, (typeof projections)[number]>();
    for (const projection of projections) {
      latest.set(projection.aggregateId, projection);
    }
    return [...latest.values()].map((projection) =>
      parsePaymentSnapshot(projection.payload, projection.aggregateId),
    );
  }

  async findByRef(paymentRef: string): Promise<PaymentSnapshot | null> {
    const projection = await this.prisma.reconProjection.findFirst({
      where: {
        aggregateType: PAYMENT_SNAPSHOT_AGGREGATE_TYPE,
        eventType: PAYMENT_SNAPSHOT_EVENT_TYPE,
        aggregateId: paymentRef,
      },
      select: { aggregateId: true, payload: true },
      orderBy: [{ asOf: 'desc' }, { projectionId: 'desc' }],
    });
    return projection ? parsePaymentSnapshot(projection.payload, projection.aggregateId) : null;
  }
}
