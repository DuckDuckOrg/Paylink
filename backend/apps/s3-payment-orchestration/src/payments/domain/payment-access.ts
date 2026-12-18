import { ForbiddenException } from '@nestjs/common';
import type { Payment } from '@prisma/client';
import type { ActorContext } from '../ports/actor-context.port';

export interface OwnerScope {
  actorType: 'CUSTOMER' | 'AGENT';
  actorId: string;
}

/** SUPPORT is a STAFF actor carrying the SUPPORT role, exactly as S2 models it. */
export function isSupport(actor: ActorContext): boolean {
  return actor.actorType === 'STAFF' && actor.roles.includes('SUPPORT');
}

/**
 * The owner scope a search must be ANDed with. SUPPORT has none; a staff actor
 * without SUPPORT may not read payments at all.
 */
export function ownerScope(actor: ActorContext): OwnerScope | undefined {
  if (isSupport(actor)) return undefined;
  if (actor.actorType === 'CUSTOMER' || actor.actorType === 'AGENT') {
    return { actorType: actor.actorType, actorId: actor.actorId };
  }
  throw new ForbiddenException('Actor may not read payments.');
}

/** Type-specific ownership check for one payment; SUPPORT reads any. */
export function authorizePaymentRead(payment: Payment, actor: ActorContext): void {
  if (isSupport(actor)) return;
  if (actor.actorType === 'CUSTOMER' && payment.customerId === actor.actorId) return;
  if (actor.actorType === 'AGENT' && payment.agentId === actor.actorId) return;
  throw new ForbiddenException('Payment does not belong to the caller.');
}
