import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

@Injectable()
export class PaymentReferenceGenerator {
  generate(now = new Date()): string {
    const year = now.getUTCFullYear();
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
    return `PL-${year}-${suffix}`;
  }
}
