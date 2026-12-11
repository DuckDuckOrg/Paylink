import { Injectable, NotImplementedException } from '@nestjs/common';

/** Application class from the approved S-subsystem class diagram. */
@Injectable()
export class ResilienceGuard {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
