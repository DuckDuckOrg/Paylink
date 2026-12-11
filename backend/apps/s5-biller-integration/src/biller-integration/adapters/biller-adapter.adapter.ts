import { Injectable, NotImplementedException } from '@nestjs/common';

/** External adapter from the approved S-subsystem class diagram. */
@Injectable()
export class BillerAdapter {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
