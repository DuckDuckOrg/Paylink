import type { ACTOR_TYPES } from '@paylink/platform';

/**
 * Repository-level audit filter (diagram: AuditSearchFilter). It mirrors the
 * fields of the existing AuditSearchQueryDto and is mapped to Prisma in the
 * repository; it is not a second controller DTO.
 */
export interface AuditSearchFilter {
  actorType?: (typeof ACTOR_TYPES)[number];
  actorId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  paymentRef?: string;
  from?: Date;
  to?: Date;
  cursor?: string;
  limit?: number;
}
