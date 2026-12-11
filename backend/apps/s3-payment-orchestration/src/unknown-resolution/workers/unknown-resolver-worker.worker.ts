import { Injectable, NotImplementedException } from '@nestjs/common';

/** Background worker from the approved S-subsystem class diagram. */
@Injectable()
export class UnknownResolverWorker {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
