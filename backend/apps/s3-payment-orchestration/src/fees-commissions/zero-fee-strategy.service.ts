import { Injectable } from '@nestjs/common';

@Injectable()
export class ZeroFeeStrategy {
  calculate(): string {
    return '0.00';
  }
}
