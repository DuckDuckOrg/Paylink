import { Injectable, NotImplementedException } from '@nestjs/common';

/** Background worker from the approved S-subsystem class diagram. */
@Injectable()
export class ReconciliationSchedulerWorker {
  notImplemented(operation: string): never {
    throw new NotImplementedException(operation);
  }
}
