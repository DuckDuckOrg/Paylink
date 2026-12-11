import { Injectable, NotImplementedException } from '@nestjs/common';

/** Application class from the approved S-subsystem class diagram. */
@Injectable()
export class FeeRuleVersioningService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
