import { Injectable } from '@nestjs/common';

export const MAX_NOTIFICATION_ATTEMPTS = 3;

@Injectable()
export class RetryHandler {
  decide(attemptNo: number): 'RETRY' | 'UNDELIVERED' {
    return attemptNo >= MAX_NOTIFICATION_ATTEMPTS ? 'UNDELIVERED' : 'RETRY';
  }
}
