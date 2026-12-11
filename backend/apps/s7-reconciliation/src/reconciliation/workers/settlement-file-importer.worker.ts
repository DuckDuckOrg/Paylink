import { Injectable, NotImplementedException } from '@nestjs/common';

/** Background worker from the approved S-subsystem class diagram. */
@Injectable()
export class SettlementFileImporter {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
