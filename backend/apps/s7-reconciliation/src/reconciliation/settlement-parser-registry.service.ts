import { BadRequestException, Injectable } from '@nestjs/common';
import { AquaCoSettlementParser } from './adapters/aqua-co-settlement-parser.adapter';
import { CanonicalCsvSettlementParser } from './adapters/canonical-csv-settlement-parser.adapter';
import { ElectroCoSettlementParser } from './adapters/electro-co-settlement-parser.adapter';
import { NetCoSettlementParser } from './adapters/net-co-settlement-parser.adapter';
import { TopUpNetSettlementParser } from './adapters/top-up-net-settlement-parser.adapter';
import { SettlementFileParser } from './adapters/settlement-file-parser.adapter';

/** Maps a biller code to its settlement format adapter. */
@Injectable()
export class SettlementParserRegistry {
  private readonly parsers: Map<string, SettlementFileParser>;

  constructor(
    canonical: CanonicalCsvSettlementParser,
    aqua: AquaCoSettlementParser,
    electro: ElectroCoSettlementParser,
    netco: NetCoSettlementParser,
    topup: TopUpNetSettlementParser,
  ) {
    this.parsers = new Map(
      [canonical, aqua, electro, netco, topup].map((parser) => [
        parser.billerCode.toUpperCase(),
        parser,
      ]),
    );
  }

  for(billerCode: string): SettlementFileParser {
    const parser = this.parsers.get(billerCode.trim().toUpperCase());
    if (!parser) {
      throw new BadRequestException(`No settlement parser for biller ${billerCode}`);
    }
    return parser;
  }
}
