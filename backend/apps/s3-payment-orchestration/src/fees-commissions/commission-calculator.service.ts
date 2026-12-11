import { Injectable, NotImplementedException } from '@nestjs/common';

/** Application class from the approved S-subsystem class diagram. */
@Injectable()
export class CommissionCalculator {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
