import { Injectable, NotImplementedException } from '@nestjs/common';
import { SettlementFileParser } from './settlement-file-parser.adapter';
import type { SettlementFile, SettlementLine } from '../domain/settlement';

/** ElectroCo format is not configured until a real settlement sample is provided. */
@Injectable()
export class ElectroCoSettlementParser extends SettlementFileParser {
  readonly billerCode = 'ELECTROCO';

  parse(_file: SettlementFile): Promise<SettlementLine[]> {
    throw new NotImplementedException('settlement format ELECTROCO is not configured');
  }
}
