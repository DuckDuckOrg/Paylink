import { Injectable, NotImplementedException } from '@nestjs/common';

/** Application class from the approved S-subsystem class diagram. */
@Injectable()
export class AmountTierLimitFilter {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
