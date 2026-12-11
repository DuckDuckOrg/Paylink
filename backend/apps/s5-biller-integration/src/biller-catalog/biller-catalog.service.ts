import { Injectable, NotImplementedException, NotFoundException } from '@nestjs/common';
import { BillerRepository } from './repositories/biller.repository';
import type {
  BillersQueryDto,
  CreateBillerRequestDto,
  UpdateBillerRequestDto,
} from './dto/billers.dto';

@Injectable()
export class BillerCatalogService {
  constructor(protected readonly repository: BillerRepository) {}

  async listBillers(_query: BillersQueryDto): Promise<never> {
    throw new NotImplementedException('billers.list');
  }

  async getServiceFields(_billerId: string, _serviceId: string): Promise<never> {
    throw new NotImplementedException('billers.fields');
  }

  async createBiller(_request: CreateBillerRequestDto): Promise<never> {
    throw new NotImplementedException('billers.create');
  }

  async updateBiller(_billerId: string, _request: UpdateBillerRequestDto): Promise<never> {
    throw new NotImplementedException('billers.update');
  }

  async disableBiller(_billerId: string): Promise<never> {
    throw new NotImplementedException('billers.disable');
  }

  /**
   * Internal read for S1. The secret stays in S5; S1 keeps no writable copy.
   * A biller without a secret cannot receive callbacks.
   */
  async webhookSecret(code: string): Promise<{ secret: string }> {
    const biller = await this.repository.findByCode(code);
    if (!biller?.webhookSecret) {
      throw new NotFoundException(`biller ${code} has no webhook secret`);
    }
    return { secret: biller.webhookSecret };
  }
}
