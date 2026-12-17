import type { ActorType, BillerProtocol, FieldDataType, SettlementCycle } from '@prisma/client';

/** A validated input field to persist under a biller service. */
export interface InputFieldCommand {
  fieldName: string;
  dataType: FieldDataType;
  required: boolean;
  validationRegex?: string | null;
  displayOrder: number;
}

/** A validated service to persist under a biller. */
export interface BillerServiceCommand {
  code: string;
  name: string;
  enabled: boolean;
  fields: InputFieldCommand[];
}

/** A validated biller create request, ready for one local write. */
export interface CreateBillerCommand {
  code: string;
  name: string;
  protocol: BillerProtocol;
  adapterKey: string;
  timeoutMs: number;
  settlementCycle: SettlementCycle;
  services: BillerServiceCommand[];
}

/** The mutable biller metadata. */
export interface UpdateBillerCommand {
  name?: string;
  enabled?: boolean;
  timeoutMs?: number;
}

/** Who changed the catalog, and the compliance window for the audit row. */
export interface AuditEntryCommand {
  actorType: ActorType;
  actorId: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId?: string;
  reason?: string;
  occurredAt: Date;
  retentionUntil: Date;
}

/** A durable idempotency claim for an optional `Idempotency-Key`. */
export interface IdempotencyClaimCommand {
  actorType: ActorType;
  actorId: string;
  endpoint: string;
  idempotencyKey: string;
  payloadHash: string;
  startedAt: Date;
  retentionUntil: Date;
}

export type ServiceInputFieldView = {
  fieldId: string;
  fieldName: string;
  dataType: FieldDataType;
  required: boolean;
  validationRegex: string | null;
  displayOrder: number;
};

export type BillerServiceView = {
  serviceId: string;
  code: string;
  name: string;
  enabled: boolean;
  fields: ServiceInputFieldView[];
};

/** The public biller view. Never carries the webhook secret. */
export type BillerView = {
  billerId: string;
  code: string;
  name: string;
  protocol: BillerProtocol;
  adapterKey: string;
  enabled: boolean;
  timeoutMs: number;
  settlementCycle: SettlementCycle;
  services: BillerServiceView[];
  createdAt: string;
  updatedAt: string;
};

export interface BillerWriteResult {
  biller: BillerView;
  replayed: boolean;
}
