import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { BillerProtocol } from '@prisma/client';
import { AquaCoAdapter } from './adapters/aqua-co-adapter.adapter';
import type { BillerAdapter } from './adapters/biller-adapter.adapter';
import { ElectroCoAdapter } from './adapters/electro-co-adapter.adapter';
import { NetCoBatchAdapter } from './adapters/net-co-batch-adapter.adapter';
import { TopUpNetAdapter } from './adapters/top-up-net-adapter.adapter';

@Injectable()
export class BillerAdapterFactory {
  constructor(
    private readonly electroCo: ElectroCoAdapter,
    private readonly aquaCo: AquaCoAdapter,
    private readonly topUpNet: TopUpNetAdapter,
    private readonly netCo: NetCoBatchAdapter,
  ) {}

  resolve(protocol: BillerProtocol, adapterKey: string): BillerAdapter {
    const key = adapterKey.toLowerCase();
    if (key.includes('electro') || protocol === 'REST_JSON') {
      return this.electroCo;
    }
    if (key.includes('aqua') || protocol === 'SOAP_XML') {
      return this.aquaCo;
    }
    if (key.includes('topup') || key.includes('top-up') || protocol === 'ASYNC_REST') {
      return this.topUpNet;
    }
    if (key.includes('netco') || key.includes('net-co') || protocol === 'CSV_BATCH') {
      return this.netCo;
    }
    throw new UnprocessableEntityException({
      code: 'UNPROCESSABLE_ENTITY',
      message: `No adapter registered for protocol=${protocol} key=${adapterKey}.`,
    });
  }
}
