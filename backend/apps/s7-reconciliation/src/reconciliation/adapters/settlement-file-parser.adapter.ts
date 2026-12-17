import type { SettlementFile, SettlementLine } from '../domain/settlement';

/** Port for one biller settlement format. */
export abstract class SettlementFileParser {
  abstract readonly billerCode: string;
  abstract parse(file: SettlementFile): Promise<SettlementLine[]>;
}
