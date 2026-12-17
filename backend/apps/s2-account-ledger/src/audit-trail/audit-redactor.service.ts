import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';

export interface AuditEntityRef {
  entityType: string;
  entityId: string;
  paymentRef?: string | null;
}

const PHONE = /(?<!\w)(?:\+20|0020|0)?1[0125](?:[\s-]?\d){8}(?!\w)/g;
const NATIONAL_ID = /\b\d{14}\b/g;
const GROUPED_PAN = /(?<![\w-])(?:\d{4}[ -]){3}\d{1,7}(?![\w-])/g;
const AMEX_PAN = /(?<![\w-])\d{4}[ -]\d{6}[ -]\d{5}(?![\w-])/g;
const COMPACT_PAN = /(?<![\w-])\d{13,19}(?![\w-])/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;

function luhnValid(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

function maskPan(value: string): string {
  return luhnValid(value) ? `[redacted-card:${value.replace(/\D/g, '').slice(-4)}]` : value;
}

export function redactPii(value: string): string {
  return value
    .replace(PHONE, (phone) => {
      const digits = phone.replace(/\D/g, '');
      const local = digits.startsWith('20') ? `0${digits.slice(2)}` : digits;
      return `${local.slice(0, 3)}******${local.slice(-2)}`;
    })
    .replace(NATIONAL_ID, '[redacted-national-id]')
    .replace(AMEX_PAN, maskPan)
    .replace(GROUPED_PAN, maskPan)
    .replace(COMPACT_PAN, maskPan)
    .replace(EMAIL, '[redacted-email]');
}

/** Masks PII before an audit row leaves S2. Stored rows stay immutable. */
@Injectable()
export class AuditRedactor {
  redactPii(value: string): string {
    return redactPii(value);
  }

  redactEntity(entity: AuditEntityRef): AuditEntityRef {
    return {
      entityType: entity.entityType,
      entityId: this.redactReference(entity.entityId),
      paymentRef: entity.paymentRef ? this.redactReference(entity.paymentRef) : entity.paymentRef,
    };
  }

  /** UUID references keep their shape; anything else is treated as text. */
  private redactReference(value: string): string {
    return isUUID(value) ? value : redactPii(value);
  }
}
