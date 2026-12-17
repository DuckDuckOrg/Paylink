import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import { SettlementFileParser } from './settlement-file-parser.adapter';
import type { SettlementFile, SettlementLine, SettlementOutcome } from '../domain/settlement';

const OUTCOMES: readonly SettlementOutcome[] = ['SUCCESS', 'FAILED', 'PENDING', 'UNKNOWN'];

const REQUIRED = ['payment_ref', 'amount_egp', 'status', 'outcome'] as const;

/**
 * Internal canonical CSV format used by the importer and its tests:
 * `payment_ref,amount_egp,status,outcome,biller_reference`.
 *
 * shortcut: no quoted fields or alternate encodings; extend when a real biller
 * sample needs them.
 */
@Injectable()
export class CanonicalCsvSettlementParser extends SettlementFileParser {
  readonly billerCode = 'CANONICAL';

  async parse(file: SettlementFile): Promise<SettlementLine[]> {
    const rows = file.content
      .split(/\r?\n/)
      .map((line, index) => ({ line, lineNo: index + 1 }))
      .filter(({ line }) => line.trim().length > 0);

    if (rows.length === 0) {
      return [];
    }
    const header = rows[0].line.split(',').map((column) => column.trim());
    for (const column of REQUIRED) {
      if (!header.includes(column)) {
        throw new TypeError(`Settlement file is missing column ${column}`);
      }
    }

    return rows.slice(1).map(({ line, lineNo }) => {
      const cells = line.split(',').map((cell) => cell.trim());
      if (cells.length !== header.length) {
        throw new TypeError(`Settlement line ${lineNo} has ${cells.length} columns`);
      }
      const value = (column: string): string => {
        const index = header.indexOf(column);
        return index >= 0 ? (cells[index] ?? '') : '';
      };
      const paymentRef = value('payment_ref');
      const outcome = value('outcome').toUpperCase() as SettlementOutcome;
      if (!OUTCOMES.includes(outcome)) {
        throw new TypeError(`Settlement line ${lineNo} has unknown outcome`);
      }
      let amountEgp: Money;
      try {
        amountEgp = Money.from(value('amount_egp'));
      } catch {
        throw new TypeError(`Settlement line ${lineNo} has invalid amount_egp`);
      }
      const billerReference = value('biller_reference');
      return {
        lineNo,
        paymentRef: paymentRef.length > 0 ? paymentRef : null,
        amountEgp,
        status: value('status'),
        outcome,
        billerReference: billerReference.length > 0 ? billerReference : null,
      };
    });
  }
}
