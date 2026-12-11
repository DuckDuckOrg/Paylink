import { Injectable, NotImplementedException } from '@nestjs/common';

/** External adapter from the approved S-subsystem class diagram. */
@Injectable()
export class ElectroCoAdapter {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
