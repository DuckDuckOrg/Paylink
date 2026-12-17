import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';

/**
 * A globally unique payment reference, generated when the request is accepted
 * and reused in every biller call, ledger line, audit row and support lookup.
 */
@Injectable()
export class PaymentReferenceGenerator {
  next(now: Date = new Date()): string {
    const stamp = [
      now.getUTCFullYear(),
      String(now.getUTCMonth() + 1).padStart(2, '0'),
      String(now.getUTCDate()).padStart(2, '0'),
      String(now.getUTCHours()).padStart(2, '0'),
      String(now.getUTCMinutes()).padStart(2, '0'),
      String(now.getUTCSeconds()).padStart(2, '0'),
    ].join('');
    return `PL-${stamp}-${randomBytes(6).toString('hex').toUpperCase()}`;
  }
}
