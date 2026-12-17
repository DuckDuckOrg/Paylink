import { Injectable, NotImplementedException } from '@nestjs/common';
import { SettlementFileParser } from './settlement-file-parser.adapter';
import type { SettlementFile, SettlementLine } from '../domain/settlement';

/** AquaCo format is not configured until a real settlement sample is provided. */
@Injectable()
export class AquaCoSettlementParser extends SettlementFileParser {
  readonly billerCode = 'AQUACO';

  parse(_file: SettlementFile): Promise<SettlementLine[]> {
    throw new NotImplementedException('settlement format AQUACO is not configured');
  }
}
