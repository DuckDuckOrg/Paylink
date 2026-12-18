import { Injectable } from '@nestjs/common';
import { SettlementFileParser } from './settlement-file-parser.adapter';
import { normalizeOutcome, parseMoney } from './settlement-format';
import type { SettlementFile, SettlementLine } from '../domain/settlement';

interface TopUpNetRow {
  paymentRef?: unknown;
  amountEgp?: unknown;
  status?: unknown;
  msisdn?: unknown;
}

/** TopUpNet JSON-lines: one `{paymentRef, amountEgp, status, msisdn}` per line. */
@Injectable()
export class TopUpNetSettlementParser extends SettlementFileParser {
  readonly billerCode = 'TOPUPNET';

  async parse(file: SettlementFile): Promise<SettlementLine[]> {
    const rows = file.content.split(/\r?\n/).filter((line) => line.trim().length > 0);
    return rows.map((row, index) => {
      const lineNo = index + 1;
      let parsed: TopUpNetRow;
      try {
        parsed = JSON.parse(row) as TopUpNetRow;
      } catch {
        throw new TypeError(`TopUpNet settlement line ${lineNo} is not valid JSON`);
      }
      if (typeof parsed.amountEgp !== 'string' || typeof parsed.status !== 'string') {
        throw new TypeError(`TopUpNet settlement line ${lineNo} is missing amountEgp or status`);
      }
      return {
        lineNo,
        paymentRef: typeof parsed.paymentRef === 'string' ? parsed.paymentRef : null,
        amountEgp: parseMoney(parsed.amountEgp, lineNo),
        status: parsed.status,
        outcome: normalizeOutcome(parsed.status),
        billerReference: typeof parsed.msisdn === 'string' ? parsed.msisdn : null,
      };
    });
  }
}
