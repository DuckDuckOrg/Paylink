import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LedgerRepository } from './ports/ledger.repository';
import { WalletBalanceProjectionRepository } from './repositories/wallet-balance-projection.repository';

/** Rebuilds the wallet projection from the append-only ledger. */
@Injectable()
export class BalanceProjectionRebuilder {
  constructor(
    private readonly ledger: LedgerRepository,
    private readonly projections: WalletBalanceProjectionRepository,
  ) {}

  async rebuild(walletId: string): Promise<{
    walletId: string;
    availableEgp: string;
    heldEgp: string;
    rebuiltAt: Date;
  }> {
    const balances = await this.ledger.getBalances(walletId);
    const rebuiltAt = new Date();
    await this.projections.save({
      walletId,
      availableEgp: new Prisma.Decimal(balances.availableEgp),
      heldEgp: new Prisma.Decimal(balances.heldEgp),
      sourcePosition: balances.sourcePosition,
      rebuiltAt,
    });
    return {
      walletId,
      availableEgp: balances.availableEgp,
      heldEgp: balances.heldEgp,
      rebuiltAt,
    };
  }
}
