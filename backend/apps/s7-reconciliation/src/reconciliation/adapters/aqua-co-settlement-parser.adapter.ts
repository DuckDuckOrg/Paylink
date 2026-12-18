import { Injectable } from '@nestjs/common';
import { SettlementFileParser } from './settlement-file-parser.adapter';
import { normalizeOutcome, parseMoney } from './settlement-format';
import type { SettlementFile, SettlementLine } from '../domain/settlement';

const ATTRIBUTE = /([a-zA-Z_]+)="([^"]*)"/g;

const attributes = (raw: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const match of raw.matchAll(ATTRIBUTE)) {
    out[match[1]] = match[2];
  }
  return out;
};

/** AquaCo SOAP-style XML: `<payment ref="..." amount_egp="..." status="..."/>`. */
@Injectable()
export class AquaCoSettlementParser extends SettlementFileParser {
  readonly billerCode = 'AQUACO';

  async parse(file: SettlementFile): Promise<SettlementLine[]> {
    const lines: SettlementLine[] = [];
    for (const match of file.content.matchAll(/<payment\b([^>]*)\/?>/g)) {
      const attrs = attributes(match[1]);
      const lineNo = lines.length + 1;
      if (!attrs.amount_egp || !attrs.status) {
        throw new TypeError(`AquaCo settlement element ${lineNo} is missing amount_egp or status`);
      }
      lines.push({
        lineNo,
        paymentRef: attrs.ref || null,
        amountEgp: parseMoney(attrs.amount_egp, lineNo),
        status: attrs.status,
        outcome: normalizeOutcome(attrs.status),
        billerReference: attrs.account || null,
      });
    }
    return lines;
  }
}
