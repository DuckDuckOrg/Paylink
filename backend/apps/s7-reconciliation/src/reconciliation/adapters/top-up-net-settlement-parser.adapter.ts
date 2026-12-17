import { Injectable, NotImplementedException } from '@nestjs/common';
import { SettlementFileParser } from './settlement-file-parser.adapter';
import type { SettlementFile, SettlementLine } from '../domain/settlement';

/** TopUpNet format is not configured until a real settlement sample is provided. */
@Injectable()
export class TopUpNetSettlementParser extends SettlementFileParser {
  readonly billerCode = 'TOPUPNET';

  parse(_file: SettlementFile): Promise<SettlementLine[]> {
    throw new NotImplementedException('settlement format TOPUPNET is not configured');
  }
}
