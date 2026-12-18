import { Injectable } from '@nestjs/common';
import { SettlementFileParser } from './settlement-file-parser.adapter';
import { normalizeOutcome, parseMoney } from './settlement-format';
import type { SettlementFile, SettlementLine } from '../domain/settlement';

const REQUIRED = ['payment_ref', 'amount_egp', 'status'] as const;

/** NetCo daily batch pipe file: `payment_ref|amount_egp|status|batch_ref`. */
@Injectable()
export class NetCoSettlementParser extends SettlementFileParser {
  readonly billerCode = 'NETCO';

  async parse(file: SettlementFile): Promise<SettlementLine[]> {
    const rows = file.content
      .split(/\r?\n/)
      .map((line, index) => ({ line, lineNo: index + 1 }))
      .filter(({ line }) => line.trim().length > 0);
    if (rows.length === 0) {
      return [];
    }
    const header = rows[0].line.split('|').map((cell) => cell.trim());
    for (const column of REQUIRED) {
      if (!header.includes(column)) {
        throw new TypeError(`NetCo settlement is missing column ${column}`);
      }
    }

    return rows.slice(1).map(({ line, lineNo }) => {
      const cells = line.split('|').map((cell) => cell.trim());
      if (cells.length !== header.length) {
        throw new TypeError(`NetCo settlement line ${lineNo} has ${cells.length} columns`);
      }
      const value = (column: string): string => cells[header.indexOf(column)] ?? '';
      const paymentRef = value('payment_ref');
      return {
        lineNo,
        paymentRef: paymentRef.length > 0 ? paymentRef : null,
        amountEgp: parseMoney(value('amount_egp'), lineNo),
        status: value('status'),
        outcome: normalizeOutcome(value('status')),
        billerReference: value('batch_ref') || null,
      };
    });
  }
}
