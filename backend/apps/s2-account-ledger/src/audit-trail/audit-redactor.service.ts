import { Injectable } from '@nestjs/common';

export interface AuditEntityRef {
  entityType: string;
  entityId: string;
  paymentRef?: string | null;
}

/** Masks PII before an audit row leaves S2. Rows themselves stay immutable. */
@Injectable()
export class AuditRedactor {
  redactPii(value: string): string {
    return value
      .replace(/\b01\d{9}\b/g, (phone) => `${phone.slice(0, 3)}******${phone.slice(-2)}`)
      .replace(/\b\d{14}\b/g, '[redacted-national-id]')
      .replace(
        /(?<![\w-])(?:\d{4}[ -]){3}\d{4}(?![\w-])/g,
        (pan) => `[redacted-card:${pan.replace(/\D/g, '').slice(-4)}]`,
      )
      .replace(/(?<![\w-])\d{16}(?![\w-])/g, (pan) => `[redacted-card:${pan.slice(-4)}]`)
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[redacted-email]');
  }

  redactEntity(entity: AuditEntityRef): AuditEntityRef {
    return {
      entityType: entity.entityType,
      entityId: this.redactReference(entity.entityId),
      paymentRef: entity.paymentRef ? this.redactReference(entity.paymentRef) : entity.paymentRef,
    };
  }

  /** References keep their shape unless they are themselves a phone or national ID. */
  private redactReference(value: string): string {
    if (/^01\d{9}$/.test(value)) return this.redactPii(value);
    if (/^\d{14}$/.test(value)) return this.redactPii(value);
    return value;
  }
}
