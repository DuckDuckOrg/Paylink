import { Injectable, NotImplementedException } from '@nestjs/common';
import { SettlementFileParser } from './settlement-file-parser.adapter';
import type { SettlementFile, SettlementLine } from '../domain/settlement';

/** NetCo format is not configured until a real settlement sample is provided. */
@Injectable()
export class NetCoSettlementParser extends SettlementFileParser {
  readonly billerCode = 'NETCO';

  parse(_file: SettlementFile): Promise<SettlementLine[]> {
    throw new NotImplementedException('settlement format NETCO is not configured');
  }
}
