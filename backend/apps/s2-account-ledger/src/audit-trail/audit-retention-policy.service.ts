import { Injectable } from '@nestjs/common';

/** Audit is kept for seven years; retention_until is a compliance date, not a TTL. */
@Injectable()
export class AuditRetentionPolicy {
  readonly retentionYears = 7;

  retentionUntil(occurredAt: Date): Date {
    const until = new Date(occurredAt);
    until.setFullYear(until.getFullYear() + this.retentionYears);
    return until;
  }

  isExpired(record: { retentionUntil: Date }, now: Date = new Date()): boolean {
    return record.retentionUntil.getTime() <= now.getTime();
  }
}
