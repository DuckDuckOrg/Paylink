import type { AuditEntry } from '../repositories/audit-record.repository';

/** Audit boundary used by the fraud pipeline. */
export abstract class AuditPort {
  abstract record(entry: AuditEntry): Promise<void>;
}
